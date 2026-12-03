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
  initialNodes,
  initialEdges,
}: WorkflowEditorProps) {
  const router = useRouter();
  const [nodes, setNodes, applyNodeChanges] = useNodesState(initialNodes);
  const [edges, setEdges, applyEdgeChanges] = useEdgesState(initialEdges);
  const [reactFlowInstance, setReactFlowInstance] = useState<ReactFlowInstance | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [connectionError, setConnectionError] = useState('');
  // Visual labels are derived from persisted handles, not stored as graph metadata.
  const displayEdges = useMemo(() => edges.map(edge => {
    if (edge.sourceHandle !== 'true' && edge.sourceHandle !== 'false') return edge;
    const active = edge.sourceHandle === 'true';
    const color = active ? '#34d399' : '#fb7185';
    return { ...edge, label: active ? 'TRUE' : 'FALSE', style: { ...edge.style, stroke: color },
      labelStyle: { fill: color, fontWeight: 600, fontSize: 10 },
      labelBgStyle: { fill: '#09090b', fillOpacity: 0.95 } };
  }), [edges]);

  const handleUnauthorized = useCallback(() => {
    localStorage.removeItem('nexus_access_token');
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
    saveState, saveError, lastSavedAt, markDirty, saveDefinition,
  } = useWorkflowPersistence({
    workflowId, versionId, nodes, edges, setNodes, setEdges,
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

  // A validation result is only eligible to unlock Run for the same saved graph.
  const graphRevisionRef = useRef(0);
  const actionRef = useRef<'save' | 'validate' | null>(null);
  const [validatedSavedRevision, setValidatedSavedRevision] = useState<number | null>(null);
  const [isEditorActionPending, setIsEditorActionPending] = useState(false);

  const markGraphDirty = useCallback(() => {
    graphRevisionRef.current += 1;
    setValidatedSavedRevision(null);
    markDirty();
    resetValidation();
  }, [markDirty, resetValidation]);

  const handleSave = useCallback(async () => {
    if (actionRef.current || isRunning || saveState === 'saved' || saveState === 'saving') return;
    actionRef.current = 'save';
    setIsEditorActionPending(true);
    // Saving can replace the local graph with the canonical server definition.
    graphRevisionRef.current += 1;
    setValidatedSavedRevision(null);
    resetValidation();
    try {
      await saveDefinition();
    } finally {
      actionRef.current = null;
      setIsEditorActionPending(false);
    }
  }, [isRunning, resetValidation, saveDefinition, saveState]);

  const handleValidate = useCallback(async () => {
    if (actionRef.current || isRunning || saveState === 'saving') return;
    actionRef.current = 'validate';
    setIsEditorActionPending(true);
    const revision = graphRevisionRef.current;
    const wasSaved = saveState === 'saved';
    setValidatedSavedRevision(null);
    try {
      await validateDefinition();
      if (revision !== graphRevisionRef.current) {
        resetValidation();
      } else if (wasSaved) {
        // The validation hook must also report 'valid' before Run is enabled.
        setValidatedSavedRevision(revision);
      }
    } finally {
      actionRef.current = null;
      setIsEditorActionPending(false);
    }
  }, [isRunning, resetValidation, saveState, validateDefinition]);

  const canRun = saveState === 'saved' && validationStatus === 'valid' &&
    validatedSavedRevision !== null && !isEditorActionPending && !isRunning;

  const handleRun = useCallback(() => {
    if (!canRun || actionRef.current || validatedSavedRevision !== graphRevisionRef.current) return;
    void runWorkflow();
  }, [canRun, runWorkflow, validatedSavedRevision]);

  const hasStartNode = useMemo(() => nodes.some((node) => node.type === 'start'), [nodes]);

  const handleNodesChange = useCallback((changes: NodeChangeset<Node>) => {
    let changesDefinition = false;
    for (const change of changes) {
      if (change.type !== 'select' && change.type !== 'dimensions') changesDefinition = true;
      if (change.type === 'remove' && change.id === selectedNodeId) setSelectedNodeId(null);
    }
    applyNodeChanges(changes);
    if (changesDefinition) markGraphDirty();
  }, [applyNodeChanges, markGraphDirty, selectedNodeId]);

  const handleEdgesChange = useCallback((changes: EdgeChangeset<Edge>) => {
    let changesDefinition = false;
    for (const change of changes) {
      if (change.type !== 'select') {
        changesDefinition = true;
        break;
      }
    }
    applyEdgeChanges(changes);
    if (changesDefinition) markGraphDirty();
  }, [applyEdgeChanges, markGraphDirty]);

  const addNode = useCallback((type: NexusNodeType, position?: { x: number; y: number }) => {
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
  }, [markGraphDirty, nodes, setNodes]);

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
    if (!connection.source || !connection.target || connection.source === connection.target) return;
    const sourceNode = nodes.find((node) => node.id === connection.source);
    const targetNode = nodes.find((node) => node.id === connection.target);
    if (!sourceNode || !targetNode || sourceNode.type === 'end' || targetNode.type === 'start') return;
    if (sourceNode.type === 'condition') {
      if (connection.sourceHandle !== 'true' && connection.sourceHandle !== 'false') {
        setConnectionError('Select the TRUE or FALSE output of the Condition.'); return;
      }
      if (edges.some(edge => edge.source === connection.source && edge.sourceHandle === connection.sourceHandle)) {
        setConnectionError('Each Condition output accepts one connection. Remove the existing edge first.'); return;
      }
      if (edges.some(edge => edge.source === connection.source && edge.target === connection.target)) {
        setConnectionError('TRUE and FALSE must have different immediate targets. They may converge later.'); return;
      }
    } else if (connection.sourceHandle === 'true' || connection.sourceHandle === 'false') {
      setConnectionError('Only Condition nodes can use TRUE and FALSE outputs.'); return;
    }
    setConnectionError('');
    setEdges((currentEdges) => addEdge({ ...connection, type: 'smoothstep' }, currentEdges));
    markGraphDirty();
  }, [edges, markGraphDirty, nodes, setEdges]);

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
  }, [apis, clearEndpoints, markGraphDirty, nodes, setNodes]);

  const handleEndpointChange = useCallback((nodeId: string, endpointId: string) => {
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
  }, [apis, endpoints, markGraphDirty, nodes, setNodes]);

  const handleRequestConfigChange = useCallback((nodeId: string, requestConfig: HttpRequestConfig) => {
    setNodes(current => current.map(node => node.id === nodeId && node.type === 'httpRequest'
      ? { ...node, data: { ...node.data, requestConfig } }
      : node));
    markGraphDirty();
  }, [markGraphDirty, setNodes]);

  const handleConditionChange = useCallback((nodeId: string, label: string, conditionConfig: ConditionConfig) => {
    setNodes(current => current.map(node => node.id === nodeId && node.type === 'condition'
      ? { ...node, data: { ...node.data, label, conditionConfig } }
      : node));
    markGraphDirty();
  }, [markGraphDirty, setNodes]);

  const isEmpty = nodes.length === 0;

  return (
    <div>
      <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950">
        <WorkflowEditorToolbar
          saveState={saveState}
          lastSavedAt={lastSavedAt}
          validationStatus={validationStatus}
          validationIssueCount={validationIssues.length}
          canRun={canRun}
          isRunning={isRunning}
          onValidate={() => void handleValidate()}
          onSave={() => void handleSave()}
          onRun={handleRun}
        />

        <div className="flex h-[calc(100vh-18rem)] min-h-[560px]" inert={isRunning}>
          <NodePalette hasStartNode={hasStartNode} onAddNode={handlePaletteAdd} />
          <div className="relative min-w-0 flex-1" onDragOver={handleDragOver} onDrop={handleDrop}>
            {isEmpty && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
                <div className="max-w-sm text-center">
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
              onConnect={onConnect}
              onNodeClick={(_event, node) => setSelectedNodeId(node.id)}
              onPaneClick={() => setSelectedNodeId(null)}
              fitView
              forceColorMode="dark"
              minZoom={0.25}
              maxZoom={2}
            >
              <Background variant={BackgroundVariant.Dots} gap={24} size={1} />
              <Controls />
              <MiniMap pannable zoomable />
            </ReactFlow>
          </div>
          <div className="w-[320px] min-w-0 shrink-0 overflow-y-auto border-l border-zinc-800 bg-zinc-950">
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
          </div>
        </div>
      </div>

      <WorkflowValidationPanel
        status={validationStatus}
        issues={validationIssues}
        error={validationError}
        onSelectNode={setSelectedNodeId}
      />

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
