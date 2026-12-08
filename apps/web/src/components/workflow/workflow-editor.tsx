'use client';

import {
  addEdge,
  Background,
  BackgroundVariant,
  Connection,
  Controls,
  Edge,
  EdgeChangeset,
  MiniMap,
  Node,
  NodeChangeset,
  NodeTypes,
  ReactFlow,
  ReactFlowInstance,
  useEdgesState,
  useNodesState,
} from '@xyflow/react';
import { DragEvent, useCallback, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { sessionFetch } from '@/components/session-request';
import { confirmLifecycleResult, hasDefinitionChanges, lifecycleError, lifecycleRequest, versionActions, type VersionSummary } from './workflow-version-client';

import { displayPorts, normalizeConnection } from './workflow-ports';
import { EndNode } from './end-node';
import { ConditionNode } from './condition-node';
import { ConditionInspector } from './condition-inspector';
import { HttpRequestNode } from './http-request-node';
import { NodePalette } from './node-palette';
import { StartNode } from './start-node';
import { isNexusNodeType, NEXUS_NODE_MIME, NexusNodeType } from './workflow-node-types';
import { WorkflowInspector } from './workflow-inspector';
import { HttpRequestInspector } from './http-request-inspector';
import type { ConditionConfig, HttpRequestConfig } from '@nexus/execution-engine';
import { WorkflowEditorToolbar } from './workflow-editor-toolbar';
import { WorkflowValidationPanel } from './workflow-validation-panel';
import { useWorkflowPersistence } from './use-workflow-persistence';
import { useWorkflowRegistry } from './use-workflow-registry';
import { useWorkflowValidation } from './use-workflow-validation';
import { useWorkflowExecution } from './use-workflow-execution';

type WorkflowEditorProps = {
  workflowId: string;
  versionId: string;
  initialRevision: number;
  version: VersionSummary;
  versions: VersionSummary[];
  onReloadVersion: (id?: string) => void;
  initialNodes: Node[];
  initialEdges: Edge[];
};

const nodeTypes: NodeTypes = {
  start: StartNode,
  httpRequest: HttpRequestNode,
  condition: ConditionNode,
  end: EndNode,
};

export function WorkflowEditor({
  workflowId,
  versionId,
  initialRevision,
  version, versions, onReloadVersion,
  initialNodes,
  initialEdges,
}: WorkflowEditorProps) {
  const router = useRouter();
  const readOnly = version.status === 'PUBLISHED';
  const [lifecycleMessage, setLifecycleMessage] = useState('');
  const [needsReload, setNeedsReload] = useState(false);
  const [nodes, setNodes, applyNodeChanges] = useNodesState(initialNodes);
  const [edges, setEdges, applyEdgeChanges] = useEdgesState(initialEdges);
  const [reactFlowInstance, setReactFlowInstance] = useState<ReactFlowInstance | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [connectionError, setConnectionError] = useState('');
  // Visual labels are derived from persisted handles, not stored as graph metadata.
  const displayEdges = useMemo(() => edges.map(edge => {
    const projected = displayPorts(edge, nodes);
    if (edge.sourceHandle !== 'true' && edge.sourceHandle !== 'false') return { ...projected, style: { ...edge.style, stroke: edge.selected ? '#a5f3fc' : '#7398a7' } };
    const active = edge.sourceHandle === 'true';
    const color = active ? '#34d399' : '#fb7185';
    return { ...projected, label: active ? 'TRUE' : 'FALSE', style: { ...edge.style, stroke: color },
      labelStyle: { fill: color, fontWeight: 600, fontSize: 10 },
      labelBgStyle: { fill: '#09090b', fillOpacity: 0.95 } };
  }), [edges, nodes]);

  const handleUnauthorized = useCallback(() => {
    router.replace('/login');
  }, [router]);

  const selectedNode = useMemo(
    () => nodes.find((node) => node.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId],
  );

  const selectedApiId = useMemo(() => {
    if (selectedNode?.type !== 'httpRequest') return '';
    const apiId = selectedNode.data.apiId;
    return typeof apiId === 'string' ? apiId : '';
  }, [selectedNode]);

  const {
    apis, endpoints, isLoadingApis, isLoadingEndpoints, registryError, clearEndpoints,
  } = useWorkflowRegistry({ selectedApiId, onUnauthorized: handleUnauthorized });

  const {
    saveState, saveError, lastSavedAt, markDirty, saveDefinition, serverRevisionRef, serverRevision,
  } = useWorkflowPersistence({
    workflowId, versionId, initialRevision, nodes, edges, setNodes, setEdges,
    onUnauthorized: handleUnauthorized,
    onInvalidHttpNode: setSelectedNodeId,
  });

  const {
    validationStatus, validationIssues, validationError, validateDefinition, resetValidation,
  } = useWorkflowValidation({
    workflowId, versionId, nodes, edges, onUnauthorized: handleUnauthorized,
  });

  const { isRunning, executionError, runWorkflow } = useWorkflowExecution({
    workflowId, versionId, onUnauthorized: handleUnauthorized,
  });

  // Serialize editor actions and invalidate validation when the local graph changes.
  const graphRevisionRef = useRef(0);
  const actionRef = useRef<'save' | 'validate' | 'lifecycle' | null>(null);
  const [isEditorActionPending, setIsEditorActionPending] = useState(false);

  const markGraphDirty = useCallback(() => {
    graphRevisionRef.current += 1;
    markDirty();
    resetValidation();
  }, [markDirty, resetValidation]);

  const handleSave = useCallback(async () => {
    if (readOnly || needsReload || actionRef.current || isRunning || saveState === 'saving') return;
    actionRef.current = 'save';
    setIsEditorActionPending(true);
    // Saving can replace the local graph with the canonical server definition.
    graphRevisionRef.current += 1;
    resetValidation();
    try {
      await saveDefinition();
    } finally {
      actionRef.current = null;
      setIsEditorActionPending(false);
    }
  }, [readOnly, needsReload, isRunning, resetValidation, saveDefinition, saveState]);

  const handleValidate = useCallback(async () => {
    if (readOnly || needsReload || actionRef.current || isRunning || saveState === 'saving') return;
    actionRef.current = 'validate';
    setIsEditorActionPending(true);
    const revision = graphRevisionRef.current;
    try {
      await validateDefinition();
      if (revision !== graphRevisionRef.current) {
        resetValidation();
      }
    } finally {
      actionRef.current = null;
      setIsEditorActionPending(false);
    }
  }, [readOnly, needsReload, isRunning, resetValidation, saveState, validateDefinition]);

  const busy = isEditorActionPending || isRunning;
  const actions = versionActions(version.status, saveState === 'saved', busy || needsReload, versions.some(v => v.status === 'DRAFT'));
  const canRun = actions.canRun;
  const handleRun = useCallback(() => {
    if (!canRun || actionRef.current || !readOnly) return;
    if (!window.confirm(`Run published version ${version.version}?`)) return;
    void runWorkflow();
  }, [canRun, readOnly, runWorkflow, version.version]);

  const switchVersion = (id?: string) => {
    if (actionRef.current || isRunning) return;
    if (!readOnly && saveState !== 'saved' && !window.confirm('Discard local unsaved changes and reload the workflow?')) return;
    onReloadVersion(id);
  };

  const handleLifecycle = async (action: 'publish' | 'copy') => {
    if (actionRef.current || isRunning || needsReload || (action === 'publish' ? !actions.canPublish : !actions.canCopy)) return;
    if (!window.confirm(action === 'publish' ? 'Publish the saved definition? Published versions cannot be edited.' : 'Create a new draft from this published version?')) return;
    actionRef.current = 'lifecycle';
    setIsEditorActionPending(true);
    setLifecycleMessage('');
    try {
      const source = { ...version, revision: serverRevisionRef.current };
      const request = lifecycleRequest(workflowId, versionId, action, source.revision);
      const response = await sessionFetch(`${process.env.NEXT_PUBLIC_API_URL}${request.path}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request.body),
      });
      if (response.status === 401) { handleUnauthorized(); return; }
      if (!response.ok) {
        if (![400, 403, 429].includes(response.status)) setNeedsReload(true);
        setLifecycleMessage(lifecycleError(response.status));
        return;
      }
      const id = confirmLifecycleResult(await response.json(), action, source);
      onReloadVersion(id);
    } catch {
      setNeedsReload(true);
      setLifecycleMessage('Version change could not be confirmed. Reload before trying again.');
    } finally {
      actionRef.current = null;
      setIsEditorActionPending(false);
    }
  };

  const hasStartNode = useMemo(() => nodes.some((node) => node.type === 'start'), [nodes]);

  const handleNodesChange = useCallback((changes: NodeChangeset<Node>) => {
    const changesDefinition = hasDefinitionChanges(changes, 'node');
    const locked = readOnly || actionRef.current || isRunning || needsReload;
    // Do not reconstruct a React Flow changeset as an array. Mixed batches
    // containing mutations are rejected in full while locked.
    if (locked && changesDefinition) return;
    if (!locked) {
      for (const change of changes) {
        if (change.type === 'remove' && change.id === selectedNodeId) setSelectedNodeId(null);
      }
    }
    applyNodeChanges(changes);
    if (changesDefinition) markGraphDirty();
  }, [applyNodeChanges, markGraphDirty, selectedNodeId, readOnly, isRunning, needsReload]);

  const handleEdgesChange = useCallback((changes: EdgeChangeset<Edge>) => {
    const changesDefinition = hasDefinitionChanges(changes, 'edge');
    if ((readOnly || actionRef.current || isRunning || needsReload) && changesDefinition) return;
    applyEdgeChanges(changes);
    if (changesDefinition) markGraphDirty();
  }, [applyEdgeChanges, markGraphDirty, readOnly, isRunning, needsReload]);

  const addNode = useCallback((type: NexusNodeType, position?: { x: number; y: number }) => {
    if (readOnly || actionRef.current || isRunning || needsReload) return null;
    if (type === 'start' && nodes.some((node) => node.type === 'start')) return null;
    const fallbackPosition = { x: 160, y: 180 };
    const id = `${type}-${crypto.randomUUID()}`;
    let data: Node['data'];
    switch (type) {
      case 'start': data = { label: 'Start' }; break;
      case 'end': data = { label: 'End' }; break;
      case 'httpRequest': data = { label: 'HTTP Request', apiId: '', endpointId: '' }; break;
      case 'condition': data = { label: 'Condition' }; break;
    }
    const newNode: Node = { id, type, position: position ?? fallbackPosition, data };
    setNodes((currentNodes) => [...currentNodes, newNode]);
    setSelectedNodeId(id);
    markGraphDirty();
    return id;
  }, [markGraphDirty, nodes, setNodes, readOnly, isRunning, needsReload]);

  const handlePaletteAdd = useCallback((type: NexusNodeType) => {
    if (!reactFlowInstance) {
      addNode(type);
      return;
    }
    const position = reactFlowInstance.screenToFlowPosition({
      x: window.innerWidth * 0.55,
      y: window.innerHeight * 0.5,
    });
    addNode(type, position);
  }, [addNode, reactFlowInstance]);

  const onConnect = useCallback((connection: Connection) => {
    if (readOnly || actionRef.current || isRunning || needsReload) return;
    const result = normalizeConnection(connection, nodes, edges);
    if (!result.connection) { setConnectionError(result.error); return; }
    const normalized = result.connection;
    setConnectionError('');
    setEdges(current => addEdge({ ...normalized, type: 'smoothstep' }, current));
    markGraphDirty();
  }, [edges, markGraphDirty, nodes, setEdges, readOnly, isRunning, needsReload]);

  const onReconnect = useCallback((oldEdge: Edge, connection: Connection) => {
    if (readOnly || actionRef.current || isRunning || needsReload) return;
    const existing = edges.find(edge => edge.id === oldEdge.id);
    if (!existing) return;
    const result = normalizeConnection(connection, nodes, edges.filter(edge => edge.id !== oldEdge.id));
    if (!result.connection) { setConnectionError(result.error); return; }
    const normalized = result.connection;
    setConnectionError('');
    setEdges(current => current.map(edge => edge.id === oldEdge.id ? { ...edge, ...normalized } : edge));
    markGraphDirty();
  }, [edges, markGraphDirty, nodes, setEdges, readOnly, isRunning, needsReload]);

  const handleDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const handleDrop = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!reactFlowInstance) return;
    const nodeType = event.dataTransfer.getData(NEXUS_NODE_MIME);
    if (!isNexusNodeType(nodeType)) return;
    const position = reactFlowInstance.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    addNode(nodeType, position);
  }, [addNode, reactFlowInstance]);

  const handleApiChange = useCallback((nodeId: string, apiId: string) => {
    if (readOnly || actionRef.current || isRunning || needsReload) return;
    const current = nodes.find(node => node.id === nodeId);
    if (!current || current.data.apiId === apiId) return;
    if (current.data.requestConfig !== undefined && !window.confirm('Changing the API will reset advanced request options. Continue?')) return;
    const api = apis.find((item) => item.id === apiId);
    setNodes((currentNodes) => currentNodes.map((node) => {
      if (node.id !== nodeId) return node;
      return {
        ...node,
        data: {
          ...node.data, apiId, endpointId: '', label: 'HTTP Request',
          apiName: api?.name ?? '', baseUrl: api?.baseUrl ?? '', method: undefined, path: undefined,
          requestConfig: undefined,
        },
      };
    }));
    clearEndpoints();
    markGraphDirty();
  }, [apis, clearEndpoints, markGraphDirty, nodes, setNodes, readOnly, isRunning, needsReload]);

  const handleEndpointChange = useCallback((nodeId: string, endpointId: string) => {
    if (readOnly || actionRef.current || isRunning || needsReload) return;
    const current = nodes.find(node => node.id === nodeId);
    if (!current || current.data.endpointId === endpointId) return;
    if (current.data.requestConfig !== undefined && !window.confirm('Changing the endpoint will reset advanced request options. Continue?')) return;
    const endpoint = endpoints.find((item) => item.id === endpointId);
    setNodes((currentNodes) => currentNodes.map((node) => {
      if (node.id !== nodeId) return node;
      if (!endpoint) {
        return {
          ...node,
          data: { ...node.data, endpointId: '', label: 'HTTP Request', method: undefined, path: undefined, requestConfig: undefined },
        };
      }
      const api = apis.find((item) => item.id === endpoint.apiId);
      return {
        ...node,
        data: {
          ...node.data, apiId: endpoint.apiId, endpointId: endpoint.id, label: endpoint.name,
          apiName: api?.name ?? '', baseUrl: api?.baseUrl ?? '', method: endpoint.method, path: endpoint.path,
          requestConfig: undefined,
        },
      };
    }));
    markGraphDirty();
  }, [apis, endpoints, markGraphDirty, nodes, setNodes, readOnly, isRunning, needsReload]);

  const handleRequestConfigChange = useCallback((nodeId: string, requestConfig: HttpRequestConfig) => {
    if (readOnly || actionRef.current || isRunning || needsReload) return;
    setNodes(current => current.map(node => node.id === nodeId && node.type === 'httpRequest'
      ? { ...node, data: { ...node.data, requestConfig } }
      : node));
    markGraphDirty();
  }, [markGraphDirty, setNodes, readOnly, isRunning, needsReload]);

  const handleConditionChange = useCallback((nodeId: string, label: string, conditionConfig: ConditionConfig) => {
    if (readOnly || actionRef.current || isRunning || needsReload) return;
    setNodes(current => current.map(node => node.id === nodeId && node.type === 'condition'
      ? { ...node, data: { ...node.data, label, conditionConfig } }
      : node));
    markGraphDirty();
  }, [markGraphDirty, setNodes, readOnly, isRunning, needsReload]);

  const isEmpty = nodes.length === 0;

  return (
    <div className="nexus-studio">
      <div className="nexus-resource-surface mb-3 flex flex-wrap items-center gap-3 rounded-xl border p-3 text-sm">
        <label htmlFor="workflow-version">Version history</label>
        <select id="workflow-version" value={versionId} disabled={busy} onChange={event => switchVersion(event.target.value)} className="rounded border border-zinc-700 bg-zinc-950 px-3 py-2">
          {versions.map(v => <option key={v.id} value={v.id}>Version {v.version} · {v.status}</option>)}
        </select>
        <span className="text-zinc-400">Revision {serverRevision}{readOnly && version.publishedAt ? ` · Published ${new Date(version.publishedAt).toLocaleString()}` : ''}</span>
        <button type="button" disabled={busy} onClick={() => switchVersion(versionId)} className="rounded border border-zinc-700 px-3 py-2 disabled:opacity-40">Reload version</button>
        {!readOnly && <button type="button" disabled={!actions.canPublish} onClick={() => void handleLifecycle('publish')} className="rounded bg-emerald-700 px-3 py-2 disabled:opacity-40">Publish saved version</button>}
        {readOnly && <button type="button" disabled={!actions.canCopy} onClick={() => void handleLifecycle('copy')} className="rounded border border-zinc-700 px-3 py-2 disabled:opacity-40">Create draft from this version</button>}
        {readOnly && versions.some(v => v.status === 'DRAFT') && <span className="text-xs text-zinc-400">An active draft already exists.</span>}
        {!readOnly && <span className="text-xs text-zinc-400">Save before publishing. Only published versions can run.</span>}
      </div>
      {lifecycleMessage && <p role="alert" className="mb-3 text-sm text-amber-300">{lifecycleMessage}</p>}
      <div className="nexus-studio-frame overflow-hidden rounded-xl border">
        <WorkflowEditorToolbar
          saveState={saveState}
          readOnly={readOnly}
          busy={busy || needsReload}
          lastSavedAt={lastSavedAt}
          validationStatus={validationStatus}
          validationIssueCount={validationIssues.length}
          canRun={canRun}
          isRunning={isRunning}
          onValidate={() => void handleValidate()}
          onSave={() => void handleSave()}
          onRun={handleRun}
        />

        <div className="nexus-studio-body" inert={busy || needsReload}>
          {!readOnly && <NodePalette hasStartNode={hasStartNode} onAddNode={handlePaletteAdd} />}
          <div className="nexus-studio-canvas relative min-w-0 flex-1" onDragOver={readOnly ? undefined : handleDragOver} onDrop={readOnly ? undefined : handleDrop}>
            <div className="pointer-events-none absolute left-3 top-3 z-10 flex flex-wrap items-center gap-2 rounded-lg border border-[#293740] bg-[#101820]/95 px-3 py-2 text-xs text-zinc-300">
              <span className="font-semibold text-cyan-200">Canvas</span>
              <span>{nodes.length} {nodes.length === 1 ? 'node' : 'nodes'} · {edges.length} {edges.length === 1 ? 'connection' : 'connections'}</span>
              {readOnly && <span className="text-emerald-300">Read only</span>}
            </div>
            {isEmpty && !readOnly && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
                <div className="mx-4 max-w-sm rounded-xl border border-[#293740] bg-[#101820]/90 p-5 text-center">
                  <p className="text-sm font-medium text-zinc-300">This workflow is empty</p>
                  <p className="mt-2 text-sm leading-6 text-zinc-600">
                    Add a node from the palette to start designing your workflow.
                  </p>
                </div>
              </div>
            )}
            <ReactFlow
              nodes={nodes}
              edges={displayEdges}
              nodeTypes={nodeTypes}
              onInit={setReactFlowInstance}
              onNodesChange={handleNodesChange}
              onEdgesChange={handleEdgesChange}
              onConnect={readOnly ? undefined : onConnect}
              onReconnect={readOnly ? undefined : onReconnect}
              nodesDraggable={actions.canEdit}
              nodesConnectable={actions.canEdit}
              edgesReconnectable={actions.canEdit}
              deleteKeyCode={actions.canEdit ? ['Backspace', 'Delete'] : null}
              onNodeClick={(_event, node) => setSelectedNodeId(node.id)}
              onPaneClick={() => setSelectedNodeId(null)}
              fitView
              forceColorMode="dark"
              minZoom={0.25}
              maxZoom={2}
            >
              <Background variant={BackgroundVariant.Dots} gap={22} size={1.15} color="#32434d" />
              <Controls />
              <MiniMap pannable zoomable />
            </ReactFlow>
          </div>
          <div className="nexus-studio-inspector min-w-0 shrink-0 overflow-y-auto">
            {readOnly ? <div className="p-4 text-sm text-zinc-300">
              <p className="font-medium">Published definition · read only</p>
              {selectedNode ? <pre className="mt-3 overflow-auto whitespace-pre-wrap break-all text-xs text-zinc-400">{JSON.stringify({ id: selectedNode.id, type: selectedNode.type, data: selectedNode.data }, null, 2)}</pre> : <p className="mt-3 text-zinc-500">Select a node to inspect its saved configuration.</p>}
            </div> : <>
            <div className="[&>*]:w-full [&>*]:min-w-0 [&>*]:border-l-0">
              {selectedNode?.type === 'condition' ? (
                <ConditionInspector key={selectedNode.id} node={selectedNode} nodes={nodes} edges={edges} onChange={handleConditionChange} />
              ) : (
              <WorkflowInspector
                selectedNode={selectedNode}
                apis={apis}
                endpoints={endpoints}
                isLoadingApis={isLoadingApis}
                isLoadingEndpoints={isLoadingEndpoints}
                registryError={registryError}
                onApiChange={handleApiChange}
                onEndpointChange={handleEndpointChange}
              />
              )}
            </div>
            {selectedNode?.type === 'httpRequest' && (
              <HttpRequestInspector key={selectedNode.id} node={selectedNode} nodes={nodes} edges={edges} onChange={handleRequestConfigChange} />
            )}
            </>}
          </div>
        </div>
      </div>

      {!readOnly && <WorkflowValidationPanel
        status={validationStatus}
        issues={validationIssues}
        error={validationError}
        onSelectNode={setSelectedNodeId}
      />}

      {connectionError && (
        <div role="alert" className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-amber-900/50 bg-amber-950/30 px-4 py-3 text-sm text-amber-300">
          <span>{connectionError}</span>
          <button type="button" className="text-xs underline" onClick={() => setConnectionError('')}>Dismiss</button>
        </div>
      )}
      {saveError && (
        <p className="mt-3 rounded-lg border border-red-900/50 bg-red-950/30 px-4 py-3 text-sm text-red-300">
          {saveError}
        </p>
      )}
      {executionError && (
        <p role="alert" className="mt-3 rounded-lg border border-red-900/50 bg-red-950/30 px-4 py-3 text-sm text-red-300">
          {executionError}
        </p>
      )}
    </div>
  );
}
