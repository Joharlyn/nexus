// Port geometry is presentation-only for conditional outputs. The engine still receives true/false.
export const portSides = ['top', 'right', 'bottom', 'left'] as const;
export type PortSide = typeof portSides[number];
type GraphNode = { id: string; type?: string; position: { x: number; y: number }; measured?: { width?: number; height?: number }; width?: number; height?: number };
type Link = { source: string; target: string; sourceHandle?: string | null; targetHandle?: string | null };
export function branchFromPort(handle: string | null | undefined): 'true' | 'false' | null {
  const match = /^(true|false)(?:-(?:top|right|bottom|left))?$/.exec(handle ?? '');
  return match ? match[1] as 'true' | 'false' : null;
}
export function isPort(handle: string | null | undefined, direction: 'in' | 'out'): boolean {
  return portSides.some(side => handle === `${direction}-${side}`);
}
function center(node: GraphNode) {
  return { x: node.position.x + (node.measured?.width ?? node.width ?? 200) / 2, y: node.position.y + (node.measured?.height ?? node.height ?? 100) / 2 };
}
export function facingSide(from: GraphNode, to: GraphNode, fallback: PortSide): PortSide {
  const a = center(from), b = center(to), dx = b.x - a.x, dy = b.y - a.y;
  if (dx === 0 && dy === 0) return fallback;
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'right' : 'left') : (dy >= 0 ? 'bottom' : 'top');
}
export function displayPorts<T extends Link>(edge: T, nodes: readonly GraphNode[]): T {
  const source = nodes.find(n => n.id === edge.source), target = nodes.find(n => n.id === edge.target);
  if (!source || !target) return edge;
  const sourceSide = facingSide(source, target, 'right'), targetSide = facingSide(target, source, 'left');
  const branch = source.type === 'condition' ? branchFromPort(edge.sourceHandle) : null;
  return { ...edge, sourceHandle: branch ? `${branch}-${sourceSide}` : isPort(edge.sourceHandle, 'out') ? edge.sourceHandle : `out-${sourceSide}`,
    targetHandle: isPort(edge.targetHandle, 'in') ? edge.targetHandle : `in-${targetSide}` };
}
export function normalizeConnection<T extends Link>(connection: T, nodes: readonly GraphNode[], edges: readonly Link[]): { connection: T; error: null } | { connection: null; error: string } {
  const source = nodes.find(n => n.id === connection.source), target = nodes.find(n => n.id === connection.target);
  const fail = (error: string) => ({ connection: null, error });
  if (!source || !target || source.id === target.id || source.type === 'end' || target.type === 'start') return fail('Connect an output to a different node input.');
  const branch = branchFromPort(connection.sourceHandle);
  if (source.type === 'condition') {
    if (!branch) return fail('Select the TRUE or FALSE output of the Condition.');
    if (edges.some(e => e.source === source.id && e.sourceHandle === branch)) return fail('Each Condition output accepts one connection. Remove the existing edge first.');
  } else if (branch || !isPort(connection.sourceHandle, 'out')) return fail('Select a valid output port.');
  if (!isPort(connection.targetHandle, 'in')) return fail('Select a valid input port.');
  if (edges.some(e => e.source === source.id && e.target === target.id)) return fail('These nodes are already connected. TRUE and FALSE require distinct immediate targets.');
  return { connection: { ...connection, sourceHandle: branch ?? connection.sourceHandle }, error: null };
}
