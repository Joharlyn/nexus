'use client';

import { Handle, Position, type NodeProps } from '@xyflow/react';
import { normalizeConditionConfig, type ConditionOperand, type ConditionOperator } from '@nexus/execution-engine';

export const CONDITION_OPERATORS: { value: ConditionOperator; label: string; symbol: string }[] = [
  { value: 'eq', label: 'Equals', symbol: '==' },
  { value: 'neq', label: 'Not equal', symbol: '!=' },
  { value: 'gt', label: 'Greater than', symbol: '>' },
  { value: 'gte', label: 'Greater than or equal', symbol: '>=' },
  { value: 'lt', label: 'Less than', symbol: '<' },
  { value: 'lte', label: 'Less than or equal', symbol: '<=' },
];

function operandLabel(operand: ConditionOperand) {
  return operand.kind === 'reference' ? 'Reference' : JSON.stringify(operand.value);
}

export function ConditionNode({ selected, data }: NodeProps) {
  let summary = '';
  try {
    const config = normalizeConditionConfig(data.conditionConfig);
    summary = `${operandLabel(config.left)} ${CONDITION_OPERATORS.find(item => item.value === config.operator)?.symbol} ${operandLabel(config.right)}`;
  } catch { /* An incomplete draft is expected. */ }
  return (
    <div className={`relative w-[230px] rounded-xl border bg-zinc-950 shadow-lg ${selected ? 'border-amber-400' : 'border-zinc-700'}`}>
      <Handle type="target" position={Position.Left} className="!h-3 !w-3 !border-2 !border-zinc-950 !bg-amber-400" />
      <div className="flex items-center gap-3 px-4 py-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-900 bg-amber-950/50 text-xs font-semibold text-amber-300">IF</div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium uppercase tracking-widest text-amber-400">Condition</p>
          <p className="mt-0.5 truncate text-sm font-semibold text-zinc-100">{typeof data.label === 'string' ? data.label : 'Condition'}</p>
        </div>
      </div>
      <div className="border-t border-zinc-800 px-4 py-2">
        <p className={`truncate font-mono text-xs ${summary ? 'text-zinc-300' : 'text-amber-400'}`} title={summary}>{summary || 'Configure condition'}</p>
      </div>
      <div className="relative border-t border-zinc-800 px-4 py-2 text-right text-[10px] font-semibold tracking-wider text-emerald-300">
        TRUE <Handle id="true" type="source" position={Position.Right} className="!h-3 !w-3 !border-2 !border-zinc-950 !bg-emerald-400" />
      </div>
      <div className="relative border-t border-zinc-800 px-4 py-2 text-right text-[10px] font-semibold tracking-wider text-rose-300">
        FALSE <Handle id="false" type="source" position={Position.Right} className="!h-3 !w-3 !border-2 !border-zinc-950 !bg-rose-400" />
      </div>
    </div>
  );
}
