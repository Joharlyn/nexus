import { Handle, Position } from '@xyflow/react';
import { portSides } from './workflow-ports';
const positions = { top: Position.Top, right: Position.Right, bottom: Position.Bottom, left: Position.Left };
export function NodePorts({ kind }: { kind: 'start' | 'httpRequest' | 'condition' | 'end' }) {
  const input = kind !== 'start';
  const outputs = kind === 'end' ? [] : kind === 'condition' ? ['true', 'false'] : ['out'];
  const ports = [...(input ? ['in'] : []), ...outputs];
  return <>{portSides.flatMap(side => ports.map((port, index) => {
    const offset = `${(index + 1) * 100 / (ports.length + 1)}%`;
    const style = side === 'top' || side === 'bottom' ? { left: offset } : { top: offset };
    const label = `${port === 'in' ? 'Input' : port === 'out' ? 'Output' : port.toUpperCase() + ' output'} · ${side}`;
    return <Handle key={`${port}-${side}`} id={`${port}-${side}`} type={port === 'in' ? 'target' : 'source'} position={positions[side]}
      style={style} className={`nexus-port nexus-port-${port}`} title={label} aria-label={label} />;
  }))}</>;
}
