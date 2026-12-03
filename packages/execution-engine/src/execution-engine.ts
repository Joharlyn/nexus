import type { ExecutableStep, ExecutionStore, JsonObject, JsonValue } from './types';
import { buildCredentialHeader, containsCredentialValue, credentialSensitiveVariants, sanitizeCredentialBody } from './credential-http';
import { ExecutionContext } from './execution-context';
import { DataReferenceResolver } from './data-reference-resolver';
import { normalizeHttpRequestConfig, validateHttpRetryPolicy } from './http-request-config';
import { buildHttpRequestOptions } from './http-request-options';
import { buildDynamicHttpRequestOptions } from './dynamic-http-options';
import { buildDynamicHttpRequestUrl } from './dynamic-http-url';
import { evaluateCondition } from './condition-evaluator';
import { validateConditionalGraph } from './conditional-graph';
import { ConditionalExecutionPlan } from './conditional-execution-plan';
import type { ConditionBranch } from './condition-config';
import { runWithRetry, type RetryAttemptResult } from './retry-engine';
import { HttpRequestConfigError } from './http-request-config';
import { ConditionEvaluationError } from './condition-evaluator';
import { ConditionConfigError } from './condition-config';
import { ConditionalGraphError } from './conditional-graph';
import { DataReferenceError } from './data-reference';
import { ExecutionContextError } from './execution-context';
import { OutboundPolicyError } from './outbound-policy-error';

type SnapshotNode = { id: string; type: string; data: JsonObject };
type SnapshotDefinition = { nodes: SnapshotNode[]; edges: { source: string; target: string; sourceHandle?: string | null }[] };
type StepResult = { output: JsonValue; statusCode: number | null; branch?: ConditionBranch };

export class ExecutionNotFoundError extends Error {
  constructor(executionId: string) {
    super(`Execution ${executionId} was not found.`);
    this.name = 'ExecutionNotFoundError';
  }
}

export class StepExecutionError extends Error {
  constructor(message: string, readonly statusCode: number | null = null, readonly output?: JsonValue) {
    super(message);
    this.name = 'StepExecutionError';
  }
}

// Only this module constructs errors whose messages are safe to persist.
class SafeStepExecutionError extends StepExecutionError {}

export type HttpTransport = (url: string, init: RequestInit) => Promise<Response>;

export class ExecutionEngine {
  constructor(private readonly store: ExecutionStore, private readonly transport: HttpTransport) {
    if (typeof transport !== 'function') throw new Error('An explicit HTTP transport is required.');
  }

  async run(executionId: string): Promise<void> {
    const execution = await this.store.findExecution(executionId);
    if (!execution) throw new ExecutionNotFoundError(executionId);
    if (execution.status !== 'PENDING') return;
    const executionStartedAt = new Date();
    const executionStartedMs = Date.now();
    // The earlier snapshot read is not an ownership guarantee. Only the atomic claim is.
    const claimed = await this.store.tryClaimExecution(execution.id, executionStartedAt);
    if (claimed === false) return;
    if (claimed !== true) throw new Error('Execution claim returned an invalid result.');
    try {
      const definition = this.parseDefinition(execution.definition);
      const nodesById = new Map(definition.nodes.map(node => [node.id, node]));
      const context = new ExecutionContext(definition);
      const resolver = new DataReferenceResolver(context);
      // Legacy snapshots retain their existing traversal and input semantics.
      const hasConditions = definition.nodes.some(node => node.type === 'condition');
      let plan: ConditionalExecutionPlan | undefined;
      if (hasConditions) {
        validateConditionalGraph(definition);
        plan = new ConditionalExecutionPlan(definition, execution.steps);
      }
      for (const step of execution.steps) {
        const node = nodesById.get(step.nodeId);
        if (!node) throw new SafeStepExecutionError('Execution step is missing from the workflow snapshot.');
        const activeSources = plan?.activeSources(step.nodeId);
        if (plan && node.type !== 'start' && activeSources!.size === 0) {
          await this.store.markStepSkipped(step.id, new Date(), 'CONDITION_BRANCH_NOT_SELECTED');
          plan.skip(step.nodeId);
          continue;
        }
        const input = context.buildStepInput(step.nodeId, activeSources);
        const stepStartedAt = new Date();
        const stepStartedMs = Date.now();
        await this.store.markStepRunning(step.id, stepStartedAt, input);
        try {
          const result = await this.executeStep(node, step, input, resolver, execution.id);
          await this.store.markStepSucceeded(step.id, {
            output: result.output, statusCode: result.statusCode,
            finishedAt: new Date(), durationMs: Date.now() - stepStartedMs,
          });
          context.recordOutput(step.nodeId, result.output);
          plan?.succeed(step.nodeId, result.branch);
        } catch (caughtError) {
          const error = this.toStepExecutionError(caughtError);
          await this.store.markStepFailed(step.id, {
            statusCode: error.statusCode,
            ...(error.output !== undefined && { output: error.output }),
            error: error.message, finishedAt: new Date(), durationMs: Date.now() - stepStartedMs,
          });
          throw error;
        }
      }
      const endOutputs: JsonObject = Object.fromEntries(definition.nodes
        .filter(node => node.type === 'end' && context.hasOutput(node.id))
        .map(node => [node.id, context.getRecordedOutput(node.id)]));
      await this.store.markExecutionCompleted(execution.id, { endOutputs }, new Date(), Date.now() - executionStartedMs);
    } catch (caughtError) {
      const finishedAt = new Date();
      await this.store.markPendingStepsSkipped(execution.id, finishedAt);
      await this.store.markExecutionFailed(execution.id,
        this.toStepExecutionError(caughtError).message,
        finishedAt, Date.now() - executionStartedMs);
    }
  }

  private async executeStep(node: SnapshotNode, step: ExecutableStep, input: JsonObject,
    resolver: DataReferenceResolver, executionId: string): Promise<StepResult> {
    switch (node.type) {
      case 'start': return { statusCode: null, output: { started: true, nodeId: node.id } };
      case 'httpRequest': return this.executeHttpRequest(node, step, resolver, executionId);
      case 'condition': {
        const output = evaluateCondition(node.data.conditionConfig, node.id, resolver);
        return { statusCode: null, output, branch: output.branch };
      }
      case 'end': return { statusCode: null, output: { completed: true, nodeId: node.id, input } };
      default: throw new SafeStepExecutionError('Unsupported execution node type.');
    }
  }

  private async executeHttpRequest(node: SnapshotNode, step: ExecutableStep,
    resolver: DataReferenceResolver, executionId: string): Promise<StepResult> {
    if (!step.method) throw new SafeStepExecutionError('HTTP Request step does not contain an HTTP method.');
    const config = normalizeHttpRequestConfig(node.data.requestConfig);
    const policy = validateHttpRetryPolicy(step.method, config.retryPolicy);
    if (policy.maxAttempts > 1 && !this.store.recordStepRetryAttempt) {
      throw new SafeStepExecutionError('Retry-enabled HTTP requests require attempt persistence.');
    }
    let url = step.url;
    let options: ReturnType<typeof buildHttpRequestOptions>;
    if (config.dynamicReferences === true) {
      const { baseUrl, path } = node.data;
      if (typeof baseUrl !== 'string' || typeof path !== 'string' || !baseUrl || !path) {
        throw new SafeStepExecutionError('HTTP Request step does not contain endpoint metadata.');
      }
      // Resolve from the immutable snapshot, never from a mutable API registry.
      url = buildDynamicHttpRequestUrl(baseUrl, path, config, node.id, resolver);
      options = buildDynamicHttpRequestOptions(step.method, config, node.id, resolver);
      // Persist the actual destination only after all dynamic request fields validate.
      await this.store.markStepRequestUrl(step.id, url);
    } else {
      if (!url) throw new SafeStepExecutionError('HTTP Request step does not contain a URL.');
      options = buildHttpRequestOptions(step.method, config);
    }
    if (!url) throw new SafeStepExecutionError('HTTP Request step does not contain a URL.');
    // Resolve request fields once; only the actual HTTP exchange may repeat.
    const destination = url;
    const method = step.method;
    const reference = config.credentialReference;
    const apiId = node.data.apiId;
    if (reference && (!this.store.resolveCredential || typeof apiId !== 'string' || !apiId)) {
      throw new SafeStepExecutionError('Credential resolution is unavailable.');
    }
    const sensitive = new Set<string>();
    const result = await runWithRetry({
      method, policy,
      attempt: async () => {
        if (!reference) return this.executeHttpAttempt(destination, method, options);
        // Never put the injected header into request configuration, input or snapshot.
        let authenticatedOptions: typeof options;
        try {
          const secret = await this.store.resolveCredential!({ executionId, credentialId: reference.credentialId,
            apiId: apiId as string, destination });
          const header = buildCredentialHeader(secret);
          for (const value of credentialSensitiveVariants(header.sensitive)) sensitive.add(value);
          const headers = new Headers(options.headers);
          if (headers.has(header.name)) throw new Error();
          headers.set(header.name, header.value);
          authenticatedOptions = { ...options, headers };
        } catch { throw new SafeStepExecutionError('Credential is unavailable for this API destination.'); }
        try { return await this.executeHttpAttempt(destination, method, authenticatedOptions, [...sensitive]); }
        catch { throw new SafeStepExecutionError('Authenticated HTTP request failed.'); }
      },
      onAttempt: this.store.recordStepRetryAttempt
        ? async record => {
          try { await this.store.recordStepRetryAttempt!(step.id, record); }
          catch {
            throw new SafeStepExecutionError(reference ? 'Authenticated HTTP attempt history is unavailable.' : 'HTTP attempt history is unavailable.');
          }
        }
        : undefined,
    });
    if (!result.outcome.ok) throw result.outcome.value;
    return result.outcome.value;
  }

  private async executeHttpAttempt(url: string, method: string,
    options: ReturnType<typeof buildHttpRequestOptions>, sensitive?: readonly string[]): Promise<RetryAttemptResult<StepResult, StepExecutionError>> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs);
    const transportFailure = (error: unknown): RetryAttemptResult<StepResult, StepExecutionError> => {
      if (controller.signal.aborted) return { ok: false, failure: { kind: 'timeout' },
        value: new SafeStepExecutionError(`HTTP request timed out after ${options.timeoutMs} ms.`) };
      return { ok: false, failure: { kind: 'transport', error },
        value: new SafeStepExecutionError(sensitive ? 'Authenticated HTTP transport failed.' : error instanceof OutboundPolicyError ? 'HTTP destination is not permitted by the outbound network policy.' : 'HTTP transport failed.') };
    };
    try {
      let response: Response;
      try {
        response = await this.transport(url, {
          method, signal: controller.signal, headers: new Headers(options.headers),
          body: options.body, redirect: 'error',
        });
      } catch (error) { return transportFailure(error); }
      let body: JsonValue;
      try { body = await this.readResponseBody(response, controller.signal); }
      catch (error) {
        // Once an HTTP error status is known it controls retry eligibility, even
        // if reading its body failed. In particular a 401 cannot become retryable.
        if (response.ok) return transportFailure(error);
        body = null;
      }
      if (response.ok && controller.signal.aborted) return transportFailure(controller.signal.reason);
      // Authenticated responses do not publish raw headers or reason phrases.
      // Sanitize body before either persistence or downstream context publication.
      const headers: JsonObject = sensitive ? {} : Object.fromEntries(response.headers.entries());
      if (sensitive) body = sanitizeCredentialBody(body, sensitive);
      const statusText = sensitive || !response.ok ? '' : response.statusText;
      const output: JsonObject = { ok: response.ok, statusCode: response.status,
        statusText, headers, body };
      if (!response.ok) return { ok: false,
        failure: { kind: 'http', statusCode: response.status },
        retryAfter: (() => {
          const raw = response.headers.get('retry-after');
          return raw !== null && sensitive && containsCredentialValue(raw, sensitive) ? 'invalid' : raw;
        })(),
        value: new SafeStepExecutionError(`HTTP request failed with status ${response.status}.`, response.status, output) };
      return { ok: true, value: { output, statusCode: response.status } };
    } finally { clearTimeout(timeout); }
  }

  private async readResponseBody(response: Response, signal: AbortSignal): Promise<JsonValue> {
    const contentType = (response.headers.get('content-type') ?? '').toLowerCase().split(';')[0]!.trim();
    if (contentType === 'application/json' || contentType.endsWith('+json')) {
      try { return this.normalizeJsonValue(await response.json()); }
      catch (error) { if (signal.aborted || !(error instanceof SyntaxError)) throw error; return null; }
    }
    return await response.text();
  }

  private parseDefinition(value: JsonValue): SnapshotDefinition {
    if (!this.isRecord(value)) throw new SafeStepExecutionError('Execution definition snapshot is invalid.');
    if (!Array.isArray(value.nodes) || !Array.isArray(value.edges)) {
      throw new SafeStepExecutionError('Execution definition snapshot must contain nodes and edges.');
    }
    const nodes = value.nodes.map((node, index): SnapshotNode => {
      if (!this.isRecord(node) || typeof node.id !== 'string' || typeof node.type !== 'string') {
        throw new SafeStepExecutionError(`Execution node at index ${index} is invalid.`);
      }
      return { id: node.id, type: node.type, data: this.isRecord(node.data ?? null) ? node.data as JsonObject : {} };
    });
    const edges = value.edges.map((edge, index) => {
      if (!this.isRecord(edge) || typeof edge.source !== 'string' || typeof edge.target !== 'string') {
        throw new SafeStepExecutionError(`Execution edge at index ${index} is invalid.`);
      }
      if (edge.sourceHandle !== undefined && edge.sourceHandle !== null && typeof edge.sourceHandle !== 'string') {
        throw new SafeStepExecutionError(`Execution edge at index ${index} has an invalid sourceHandle.`);
      }
      return { source: edge.source, target: edge.target, sourceHandle: edge.sourceHandle };
    });
    return { nodes, edges };
  }

  private toStepExecutionError(value: unknown): StepExecutionError {
    if (value instanceof SafeStepExecutionError) return value;
    // Do not trust even typed errors' message strings: validators can embed
    // user-controlled node IDs, paths and reference keys, or nested causes.
    if (value instanceof HttpRequestConfigError) return new SafeStepExecutionError('HTTP request configuration or data reference is invalid.');
    if (value instanceof ConditionConfigError || value instanceof ConditionEvaluationError) return new SafeStepExecutionError('Condition configuration or evaluation failed.');
    if (value instanceof ConditionalGraphError) return new SafeStepExecutionError('Conditional workflow graph is invalid.');
    if (value instanceof DataReferenceError || value instanceof ExecutionContextError) return new SafeStepExecutionError('Workflow data reference or context is unavailable.');
    return new SafeStepExecutionError('Workflow execution failed.');
  }

  private normalizeJsonValue(value: unknown): JsonValue {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (Array.isArray(value)) return value.map(item => this.normalizeJsonValue(item));
    if (typeof value === 'object' && value !== null) return Object.fromEntries(
      Object.entries(value).filter(([, item]) => item !== undefined).map(([key, item]) => [key, this.normalizeJsonValue(item)]));
    return String(value);
  }

  private isRecord(value: JsonValue): value is JsonObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }
}
