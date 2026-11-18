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

import {
  DragEvent,
  useCallback,
  useMemo,
  useState,
} from 'react';

import { useRouter } from 'next/navigation';

import { EndNode } from './end-node';
import { HttpRequestNode } from './http-request-node';
import { NodePalette } from './node-palette';
import { StartNode } from './start-node';

import {
  isNexusNodeType,
  NEXUS_NODE_MIME,
  NexusNodeType,
} from './workflow-node-types';

import {
  WorkflowInspector,
} from './workflow-inspector';

import {
  WorkflowEditorToolbar,
} from './workflow-editor-toolbar';

import {
  WorkflowValidationPanel,
} from './workflow-validation-panel';

import {
  useWorkflowPersistence,
} from './use-workflow-persistence';

import {
  useWorkflowRegistry,
} from './use-workflow-registry';

import {
  useWorkflowValidation,
} from './use-workflow-validation';

type WorkflowEditorProps = {
  workflowId: string;
  versionId: string;
  initialNodes: Node[];
  initialEdges: Edge[];
};

const nodeTypes: NodeTypes = {
  start: StartNode,
  httpRequest: HttpRequestNode,
  end: EndNode,
};

export function WorkflowEditor({
  workflowId,
  versionId,
  initialNodes,
  initialEdges,
}: WorkflowEditorProps) {
  const router = useRouter();

  const [
    nodes,
    setNodes,
    applyNodeChanges,
  ] = useNodesState(initialNodes);

  const [
    edges,
    setEdges,
    applyEdgeChanges,
  ] = useEdgesState(initialEdges);

  const [
    reactFlowInstance,
    setReactFlowInstance,
  ] =
    useState<ReactFlowInstance | null>(
      null,
    );

  const [
    selectedNodeId,
    setSelectedNodeId,
  ] =
    useState<string | null>(
      null,
    );

  const handleUnauthorized =
    useCallback(() => {
      localStorage.removeItem(
        'nexus_access_token',
      );

      router.replace('/login');
    }, [router]);

  const selectedNode = useMemo(
    () =>
      nodes.find(
        (node) =>
          node.id === selectedNodeId,
      ) ?? null,
    [
      nodes,
      selectedNodeId,
    ],
  );

  const selectedApiId = useMemo(() => {
    if (
      selectedNode?.type !==
      'httpRequest'
    ) {
      return '';
    }

    const apiId =
      selectedNode.data.apiId;

    return typeof apiId === 'string'
      ? apiId
      : '';
  }, [selectedNode]);

  const {
    apis,
    endpoints,
    isLoadingApis,
    isLoadingEndpoints,
    registryError,
    clearEndpoints,
  } = useWorkflowRegistry({
    selectedApiId,
    onUnauthorized:
      handleUnauthorized,
  });

  const {
    saveState,
    saveError,
    lastSavedAt,
    markDirty,
    saveDefinition,
  } = useWorkflowPersistence({
    workflowId,
    versionId,
    nodes,
    edges,
    setNodes,
    setEdges,
    onUnauthorized:
      handleUnauthorized,

    onInvalidHttpNode:
      setSelectedNodeId,
  });

  const {
    validationStatus,
    validationIssues,
    validationError,
    validateDefinition,
    resetValidation,
  } = useWorkflowValidation({
    workflowId,
    versionId,
    nodes,
    edges,
    onUnauthorized:
      handleUnauthorized,
  });

  const markGraphDirty =
    useCallback(() => {
      markDirty();
      resetValidation();
    }, [
      markDirty,
      resetValidation,
    ]);

  const hasStartNode = useMemo(
    () =>
      nodes.some(
        (node) =>
          node.type === 'start',
      ),
    [nodes],
  );

  const handleNodesChange =
    useCallback(
      (
        changes: NodeChangeset<Node>,
      ) => {
        let changesDefinition = false;

        for (const change of changes) {
          if (
            change.type !== 'select' &&
            change.type !== 'dimensions'
          ) {
            changesDefinition = true;
          }

          if (
            change.type === 'remove' &&
            change.id === selectedNodeId
          ) {
            setSelectedNodeId(null);
          }
        }

        applyNodeChanges(changes);

        if (changesDefinition) {
          markGraphDirty();
        }
      },
      [
        applyNodeChanges,
        markGraphDirty,
        selectedNodeId,
      ],
    );

  const handleEdgesChange =
    useCallback(
      (
        changes: EdgeChangeset<Edge>,
      ) => {
        let changesDefinition = false;

        for (const change of changes) {
          if (change.type !== 'select') {
            changesDefinition = true;
            break;
          }
        }

        applyEdgeChanges(changes);

        if (changesDefinition) {
          markGraphDirty();
        }
      },
      [
        applyEdgeChanges,
        markGraphDirty,
      ],
    );

  const addNode = useCallback(
    (
      type: NexusNodeType,
      position?: {
        x: number;
        y: number;
      },
    ) => {
      if (
        type === 'start' &&
        nodes.some(
          (node) =>
            node.type === 'start',
        )
      ) {
        return null;
      }

      const fallbackPosition = {
        x: 160,
        y: 180,
      };

      const id =
        `${type}-${crypto.randomUUID()}`;

      let data: Node['data'];

      switch (type) {
        case 'start':
          data = {
            label: 'Start',
          };
          break;

        case 'end':
          data = {
            label: 'End',
          };
          break;

        case 'httpRequest':
          data = {
            label: 'HTTP Request',
            apiId: '',
            endpointId: '',
          };
          break;
      }

      const newNode: Node = {
        id,
        type,
        position:
          position ??
          fallbackPosition,
        data,
      };

      setNodes(
        (currentNodes) => [
          ...currentNodes,
          newNode,
        ],
      );

      setSelectedNodeId(id);

      markGraphDirty();

      return id;
    },
    [
      markGraphDirty,
      nodes,
      setNodes,
    ],
  );

  const handlePaletteAdd =
    useCallback(
      (type: NexusNodeType) => {
        if (!reactFlowInstance) {
          addNode(type);
          return;
        }

        const position =
          reactFlowInstance.screenToFlowPosition(
            {
              x:
                window.innerWidth *
                0.55,
              y:
                window.innerHeight *
                0.5,
            },
          );

        addNode(
          type,
          position,
        );
      },
      [
        addNode,
        reactFlowInstance,
      ],
    );

  const onConnect = useCallback(
    (connection: Connection) => {
      if (
        !connection.source ||
        !connection.target
      ) {
        return;
      }

      if (
        connection.source ===
        connection.target
      ) {
        return;
      }

      const sourceNode =
        nodes.find(
          (node) =>
            node.id ===
            connection.source,
        );

      const targetNode =
        nodes.find(
          (node) =>
            node.id ===
            connection.target,
        );

      if (
        !sourceNode ||
        !targetNode
      ) {
        return;
      }

      if (
        sourceNode.type === 'end'
      ) {
        return;
      }

      if (
        targetNode.type === 'start'
      ) {
        return;
      }

      setEdges(
        (currentEdges) =>
          addEdge(
            {
              ...connection,
              type: 'smoothstep',
            },
            currentEdges,
          ),
      );

      markGraphDirty();
    },
    [
      markGraphDirty,
      nodes,
      setEdges,
    ],
  );

  const handleDragOver =
    useCallback(
      (
        event: DragEvent<HTMLDivElement>,
      ) => {
        event.preventDefault();

        event.dataTransfer.dropEffect =
          'move';
      },
      [],
    );

  const handleDrop =
    useCallback(
      (
        event: DragEvent<HTMLDivElement>,
      ) => {
        event.preventDefault();

        if (!reactFlowInstance) {
          return;
        }

        const nodeType =
          event.dataTransfer.getData(
            NEXUS_NODE_MIME,
          );

        if (
          !isNexusNodeType(nodeType)
        ) {
          return;
        }

        const position =
          reactFlowInstance.screenToFlowPosition(
            {
              x: event.clientX,
              y: event.clientY,
            },
          );

        addNode(
          nodeType,
          position,
        );
      },
      [
        addNode,
        reactFlowInstance,
      ],
    );

  const handleApiChange =
    useCallback(
      (
        nodeId: string,
        apiId: string,
      ) => {
        const api =
          apis.find(
            (item) =>
              item.id === apiId,
          );

        setNodes(
          (currentNodes) =>
            currentNodes.map(
              (node) => {
                if (
                  node.id !== nodeId
                ) {
                  return node;
                }

                return {
                  ...node,
                  data: {
                    ...node.data,
                    apiId,
                    endpointId: '',
                    label:
                      'HTTP Request',
                    apiName:
                      api?.name ?? '',
                    baseUrl:
                      api?.baseUrl ?? '',
                    method: undefined,
                    path: undefined,
                  },
                };
              },
            ),
        );

        clearEndpoints();
        markGraphDirty();
      },
      [
        apis,
        clearEndpoints,
        markGraphDirty,
        setNodes,
      ],
    );

  const handleEndpointChange =
    useCallback(
      (
        nodeId: string,
        endpointId: string,
      ) => {
        const endpoint =
          endpoints.find(
            (item) =>
              item.id === endpointId,
          );

        setNodes(
          (currentNodes) =>
            currentNodes.map(
              (node) => {
                if (
                  node.id !== nodeId
                ) {
                  return node;
                }

                if (!endpoint) {
                  return {
                    ...node,
                    data: {
                      ...node.data,
                      endpointId: '',
                      label:
                        'HTTP Request',
                      method: undefined,
                      path: undefined,
                    },
                  };
                }

                const api =
                  apis.find(
                    (item) =>
                      item.id ===
                      endpoint.apiId,
                  );

                return {
                  ...node,
                  data: {
                    ...node.data,
                    apiId:
                      endpoint.apiId,
                    endpointId:
                      endpoint.id,
                    label:
                      endpoint.name,
                    apiName:
                      api?.name ?? '',
                    baseUrl:
                      api?.baseUrl ?? '',
                    method:
                      endpoint.method,
                    path:
                      endpoint.path,
                  },
                };
              },
            ),
        );

        markGraphDirty();
      },
      [
        apis,
        endpoints,
        markGraphDirty,
        setNodes,
      ],
    );

  const isEmpty =
    nodes.length === 0;

  return (
    <div>
      <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950">
        <WorkflowEditorToolbar
          saveState={saveState}
          lastSavedAt={
            lastSavedAt
          }
          validationStatus={
            validationStatus
          }
          validationIssueCount={
            validationIssues.length
          }
          onValidate={() =>
            void validateDefinition()
          }
          onSave={() =>
            void saveDefinition()
          }
        />

        <div className="flex h-[calc(100vh-18rem)] min-h-[560px]">
          <NodePalette
            hasStartNode={
              hasStartNode
            }
            onAddNode={
              handlePaletteAdd
            }
          />

          <div
            className="relative min-w-0 flex-1"
            onDragOver={
              handleDragOver
            }
            onDrop={
              handleDrop
            }
          >
            {isEmpty && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
                <div className="max-w-sm text-center">
                  <p className="text-sm font-medium text-zinc-300">
                    This workflow is
                    empty
                  </p>

                  <p className="mt-2 text-sm leading-6 text-zinc-600">
                    Add a node from the
                    palette to start
                    designing your
                    workflow.
                  </p>
                </div>
              </div>
            )}

            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={
                nodeTypes
              }
              onInit={
                setReactFlowInstance
              }
              onNodesChange={
                handleNodesChange
              }
              onEdgesChange={
                handleEdgesChange
              }
              onConnect={
                onConnect
              }
              onNodeClick={(
                _event,
                node,
              ) =>
                setSelectedNodeId(
                  node.id,
                )
              }
              onPaneClick={() =>
                setSelectedNodeId(
                  null,
                )
              }
              fitView
              forceColorMode="dark"
              minZoom={0.25}
              maxZoom={2}
            >
              <Background
                variant={
                  BackgroundVariant.Dots
                }
                gap={24}
                size={1}
              />

              <Controls />

              <MiniMap
                pannable
                zoomable
              />
            </ReactFlow>
          </div>

          <WorkflowInspector
            selectedNode={
              selectedNode
            }
            apis={apis}
            endpoints={
              endpoints
            }
            isLoadingApis={
              isLoadingApis
            }
            isLoadingEndpoints={
              isLoadingEndpoints
            }
            registryError={
              registryError
            }
            onApiChange={
              handleApiChange
            }
            onEndpointChange={
              handleEndpointChange
            }
          />
        </div>
      </div>

      <WorkflowValidationPanel
        status={validationStatus}
        issues={validationIssues}
        error={validationError}
        onSelectNode={
          setSelectedNodeId
        }
      />

      {saveError && (
        <p className="mt-3 rounded-lg border border-red-900/50 bg-red-950/30 px-4 py-3 text-sm text-red-300">
          {saveError}
        </p>
      )}
    </div>
  );
}