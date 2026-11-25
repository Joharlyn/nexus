import type {
  ExecutableStep,
  ExecutionStore,
  JsonObject,
  JsonValue,
} from './types';
import { buildHttpRequestOptions } from './http-request-options';

type SnapshotNode = {
  id: string;
  type: string;
  requestConfig?: JsonValue;
};

type SnapshotEdge = {
  source: string;
  target: string;
};

type SnapshotDefinition = {
  nodes: SnapshotNode[];
  edges: SnapshotEdge[];
};

type StepResult = {
  output: JsonValue;
  statusCode: number | null;
};

export class ExecutionNotFoundError
  extends Error
{
  constructor(
    executionId: string,
  ) {
    super(
      `Execution ${executionId} was not found.`,
    );

    this.name =
      'ExecutionNotFoundError';
  }
}

export class StepExecutionError
  extends Error
{
  constructor(
    message: string,
    readonly statusCode:
      | number
      | null = null,
    readonly output?: JsonValue,
  ) {
    super(message);

    this.name =
      'StepExecutionError';
  }
}

export class ExecutionEngine {
  constructor(
    private readonly store:
      ExecutionStore,
  ) {}

  async run(
    executionId: string,
  ): Promise<void> {
    const execution =
      await this.store.findExecution(
        executionId,
      );

    if (!execution) {
      throw new ExecutionNotFoundError(
        executionId,
      );
    }

    if (
      execution.status !==
      'PENDING'
    ) {
      return;
    }

    const definition =
      this.parseDefinition(
        execution.definition,
      );

    const nodesById =
      new Map(
        definition.nodes.map(
          (node) => [
            node.id,
            node,
          ],
        ),
      );

    const incoming =
      this.buildIncomingMap(
        definition,
      );

    const outputs =
      new Map<
        string,
        JsonValue
      >();

    const executionStartedAt =
      new Date();

    const executionStartedMs =
      Date.now();

    await this.store.markExecutionRunning(
      execution.id,
      executionStartedAt,
    );

    try {
      for (
        const step of
        execution.steps
      ) {
        const node =
          nodesById.get(
            step.nodeId,
          );

        if (!node) {
          throw new StepExecutionError(
            `Execution step ${step.nodeId} does not exist in the workflow snapshot.`,
          );
        }

        const input =
          this.buildStepInput(
            step.nodeId,
            incoming,
            outputs,
          );

        const stepStartedAt =
          new Date();

        const stepStartedMs =
          Date.now();

        await this.store.markStepRunning(
          step.id,
          stepStartedAt,
          input,
        );

        try {
          const result =
            await this.executeStep(
              node,
              step,
              input,
            );

          const stepFinishedAt =
            new Date();

          const stepDurationMs =
            Date.now() -
            stepStartedMs;

          await this.store.markStepSucceeded(
            step.id,
            {
              output:
                result.output,

              statusCode:
                result.statusCode,

              finishedAt:
                stepFinishedAt,

              durationMs:
                stepDurationMs,
            },
          );

          outputs.set(
            step.nodeId,
            result.output,
          );
        } catch (caughtError) {
          const stepFinishedAt =
            new Date();

          const stepDurationMs =
            Date.now() -
            stepStartedMs;

          const executionError =
            this.toStepExecutionError(
              caughtError,
            );

          await this.store.markStepFailed(
            step.id,
            {
              statusCode:
                executionError.statusCode,

              ...(executionError.output !==
                undefined && {
                output:
                  executionError.output,
              }),

              error:
                executionError.message,

              finishedAt:
                stepFinishedAt,

              durationMs:
                stepDurationMs,
            },
          );

          await this.store.markPendingStepsSkipped(
            execution.id,
            stepFinishedAt,
          );

          throw executionError;
        }
      }

      const executionFinishedAt =
        new Date();

      const executionDurationMs =
        Date.now() -
        executionStartedMs;

      const finalOutput =
        this.buildExecutionOutput(
          definition,
          outputs,
        );

      await this.store.markExecutionCompleted(
        execution.id,
        finalOutput,
        executionFinishedAt,
        executionDurationMs,
      );
    } catch (caughtError) {
      const executionFinishedAt =
        new Date();

      const executionDurationMs =
        Date.now() -
        executionStartedMs;

      const message =
        caughtError instanceof Error
          ? caughtError.message
          : 'Workflow execution failed.';

      await this.store.markExecutionFailed(
        execution.id,
        message,
        executionFinishedAt,
        executionDurationMs,
      );
    }
  }

  private async executeStep(
    node: SnapshotNode,
    step: ExecutableStep,
    input: JsonObject,
  ): Promise<StepResult> {
    switch (node.type) {
      case 'start':
        return {
          statusCode: null,

          output: {
            started: true,
            nodeId: node.id,
          },
        };

      case 'httpRequest':
        return this.executeHttpRequest(step, node.requestConfig);

      case 'end':
        return {
          statusCode: null,

          output: {
            completed: true,
            nodeId: node.id,
            input,
          },
        };

      default:
        throw new StepExecutionError(
          `Unsupported execution node type: ${node.type}.`,
        );
    }
  }

  private async executeHttpRequest(
    step: ExecutableStep,
    requestConfig: unknown,
  ): Promise<StepResult> {
    if (!step.method) {
      throw new StepExecutionError(
        `HTTP Request step ${step.nodeId} does not contain an HTTP method.`,
      );
    }

    if (!step.url) {
      throw new StepExecutionError(
        `HTTP Request step ${step.nodeId} does not contain a URL.`,
      );
    }

    const options = buildHttpRequestOptions(step.method, requestConfig);

    const controller =
      new AbortController();

    const timeout =
      setTimeout(
        () => {
          controller.abort();
        },
        options.timeoutMs,
      );

    try {
      const response =
        await fetch(
          step.url,
          {
            method:
              step.method,

            signal:
              controller.signal,

            headers: options.headers,
            body: options.body,
            redirect: 'error',
          },
        );

      const body =
        await this.readResponseBody(response, controller.signal);

      const headers:
        JsonObject =
        {};

      for (
        const [
          key,
          value,
        ] of
        response.headers.entries()
      ) {
        headers[key] =
          value;
      }

      const output:
        JsonObject =
        {
          ok:
            response.ok,

          statusCode:
            response.status,

          statusText:
            response.statusText,

          headers,

          body,
        };

      if (!response.ok) {
        throw new StepExecutionError(
          `HTTP request failed with status ${response.status} ${response.statusText}.`,
          response.status,
          output,
        );
      }

      return {
        output,

        statusCode:
          response.status,
      };
    } catch (caughtError) {
      if (
        caughtError instanceof
        StepExecutionError
      ) {
        throw caughtError;
      }

      if (controller.signal.aborted) {
        throw new StepExecutionError(
          `HTTP request timed out after ${options.timeoutMs} ms.`,
        );
      }

      const message =
        caughtError instanceof Error
          ? caughtError.message
          : 'Unknown network error.';

      throw new StepExecutionError(
        `HTTP request failed: ${message}`,
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  private async readResponseBody(
    response: Response,
    signal: AbortSignal,
  ): Promise<JsonValue> {
    const contentType =
      response.headers.get(
        'content-type',
      ) ?? '';

    if (
      contentType.toLowerCase().split(';')[0].trim() === 'application/json' ||
      contentType.toLowerCase().split(';')[0].trim().endsWith('+json')
    ) {
      try {
        const value:
          unknown =
          await response.json();

        return this.normalizeJsonValue(
          value,
        );
      } catch (error) {
        if (signal.aborted || !(error instanceof SyntaxError)) throw error;
        return null;
      }
    }

    return await response.text();
  }

  private buildStepInput(
    nodeId: string,
    incoming: Map<
      string,
      string[]
    >,
    outputs: Map<
      string,
      JsonValue
    >,
  ): JsonObject {
    const sourceNodeIds =
      incoming.get(nodeId) ??
      [];

    const sourceOutputs:
      JsonObject =
      {};

    for (
      const sourceNodeId of
      sourceNodeIds
    ) {
      const output =
        outputs.get(
          sourceNodeId,
        );

      if (
        output !==
        undefined
      ) {
        sourceOutputs[
          sourceNodeId
        ] = output;
      }
    }

    return {
      sourceOutputs,
    };
  }

  private buildExecutionOutput(
    definition:
      SnapshotDefinition,
    outputs: Map<
      string,
      JsonValue
    >,
  ): JsonObject {
    const endOutputs:
      JsonObject =
      {};

    for (
      const node of
      definition.nodes
    ) {
      if (
        node.type !== 'end'
      ) {
        continue;
      }

      const output =
        outputs.get(
          node.id,
        );

      if (
        output !==
        undefined
      ) {
        endOutputs[
          node.id
        ] = output;
      }
    }

    return {
      endOutputs,
    };
  }

  private buildIncomingMap(
    definition:
      SnapshotDefinition,
  ) {
    const incoming =
      new Map<
        string,
        string[]
      >();

    for (
      const node of
      definition.nodes
    ) {
      incoming.set(
        node.id,
        [],
      );
    }

    for (
      const edge of
      definition.edges
    ) {
      incoming
        .get(
          edge.target,
        )
        ?.push(
          edge.source,
        );
    }

    return incoming;
  }

  private parseDefinition(
    value: JsonValue,
  ): SnapshotDefinition {
    if (
      !this.isRecord(value)
    ) {
      throw new StepExecutionError(
        'Execution definition snapshot is invalid.',
      );
    }

    if (
      !Array.isArray(
        value.nodes,
      ) ||
      !Array.isArray(
        value.edges,
      )
    ) {
      throw new StepExecutionError(
        'Execution definition snapshot must contain nodes and edges.',
      );
    }

    const nodes =
      value.nodes.map(
        (
          node,
          index,
        ) => {
          if (
            !this.isRecord(
              node,
            ) ||
            typeof node.id !==
              'string' ||
            typeof node.type !==
              'string'
          ) {
            throw new StepExecutionError(
              `Execution node at index ${index} is invalid.`,
            );
          }

          return {
            id:
              node.id,

            type: node.type,
          requestConfig: this.isRecord(node.data ?? null)
            ? (node.data as JsonObject).requestConfig
            : undefined,
        };
        },
      );

    const edges =
      value.edges.map(
        (
          edge,
          index,
        ) => {
          if (
            !this.isRecord(
              edge,
            ) ||
            typeof edge.source !==
              'string' ||
            typeof edge.target !==
              'string'
          ) {
            throw new StepExecutionError(
              `Execution edge at index ${index} is invalid.`,
            );
          }

          return {
            source:
              edge.source,

            target:
              edge.target,
          };
        },
      );

    return {
      nodes,
      edges,
    };
  }

  private toStepExecutionError(
    value: unknown,
  ) {
    if (
      value instanceof
      StepExecutionError
    ) {
      return value;
    }

    if (
      value instanceof Error
    ) {
      return new StepExecutionError(
        value.message,
      );
    }

    return new StepExecutionError(
      'Workflow step execution failed.',
    );
  }

  private normalizeJsonValue(
    value: unknown,
  ): JsonValue {
    if (
      value === null ||
      typeof value ===
        'string' ||
      typeof value ===
        'boolean'
    ) {
      return value;
    }

    if (
      typeof value ===
      'number'
    ) {
      return Number.isFinite(
        value,
      )
        ? value
        : null;
    }

    if (
      Array.isArray(value)
    ) {
      return value.map(
        (item) =>
          this.normalizeJsonValue(
            item,
          ),
      );
    }

    if (
      this.isUnknownRecord(
        value,
      )
    ) {
      const result:
        JsonObject =
        {};

      for (
        const [
          key,
          item,
        ] of
        Object.entries(value)
      ) {
        if (
          item === undefined
        ) {
          continue;
        }

        result[key] =
          this.normalizeJsonValue(
            item,
          );
      }

      return result;
    }

    return String(value);
  }

  private isRecord(
    value: JsonValue,
  ): value is JsonObject {
    return (
      typeof value ===
        'object' &&
      value !== null &&
      !Array.isArray(value)
    );
  }

  private isUnknownRecord(
    value: unknown,
  ): value is Record<
    string,
    unknown
  > {
    return (
      typeof value ===
        'object' &&
      value !== null &&
      !Array.isArray(value)
    );
  }
}