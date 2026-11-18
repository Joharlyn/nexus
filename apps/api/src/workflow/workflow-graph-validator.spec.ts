import {
  validateWorkflowGraph,
} from './workflow-graph-validator';

describe('validateWorkflowGraph', () => {
  it('accepts a complete Start -> HTTP Request -> End workflow', () => {
    const result = validateWorkflowGraph(
      [
        {
          id: 'start-1',
          type: 'start',
        },
        {
          id: 'http-1',
          type: 'httpRequest',
        },
        {
          id: 'end-1',
          type: 'end',
        },
      ],
      [
        {
          id: 'edge-1',
          source: 'start-1',
          target: 'http-1',
        },
        {
          id: 'edge-2',
          source: 'http-1',
          target: 'end-1',
        },
      ],
    );

    expect(result).toEqual({
      valid: true,
      issues: [],
    });
  });

  it('rejects a workflow without a Start node', () => {
    const result = validateWorkflowGraph(
      [
        {
          id: 'http-1',
          type: 'httpRequest',
        },
        {
          id: 'end-1',
          type: 'end',
        },
      ],
      [
        {
          id: 'edge-1',
          source: 'http-1',
          target: 'end-1',
        },
      ],
    );

    expect(result.valid).toBe(false);

    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'MISSING_START',
        }),
      ]),
    );
  });

  it('rejects a workflow without an End node', () => {
    const result = validateWorkflowGraph(
      [
        {
          id: 'start-1',
          type: 'start',
        },
        {
          id: 'http-1',
          type: 'httpRequest',
        },
      ],
      [
        {
          id: 'edge-1',
          source: 'start-1',
          target: 'http-1',
        },
      ],
    );

    expect(result.valid).toBe(false);

    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'MISSING_END',
        }),
      ]),
    );
  });

  it('rejects nodes that cannot be reached from Start', () => {
    const result = validateWorkflowGraph(
      [
        {
          id: 'start-1',
          type: 'start',
        },
        {
          id: 'end-1',
          type: 'end',
        },
        {
          id: 'http-isolated',
          type: 'httpRequest',
        },
      ],
      [
        {
          id: 'edge-1',
          source: 'start-1',
          target: 'end-1',
        },
      ],
    );

    expect(result.valid).toBe(false);

    expect(result.issues).toEqual(
      expect.arrayContaining([
        {
          code: 'UNREACHABLE_NODE',
          nodeId: 'http-isolated',
          message:
            'Node http-isolated cannot be reached from the Start node.',
        },
      ]),
    );
  });

  it('rejects reachable nodes that cannot reach an End node', () => {
    const result = validateWorkflowGraph(
      [
        {
          id: 'start-1',
          type: 'start',
        },
        {
          id: 'http-1',
          type: 'httpRequest',
        },
        {
          id: 'end-1',
          type: 'end',
        },
      ],
      [
        {
          id: 'edge-1',
          source: 'start-1',
          target: 'http-1',
        },
      ],
    );

    expect(result.valid).toBe(false);

    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'NO_PATH_TO_END',
          nodeId: 'start-1',
        }),
        expect.objectContaining({
          code: 'NO_PATH_TO_END',
          nodeId: 'http-1',
        }),
      ]),
    );
  });

  it('detects directed cycles', () => {
    const result = validateWorkflowGraph(
      [
        {
          id: 'start-1',
          type: 'start',
        },
        {
          id: 'http-1',
          type: 'httpRequest',
        },
        {
          id: 'http-2',
          type: 'httpRequest',
        },
        {
          id: 'end-1',
          type: 'end',
        },
      ],
      [
        {
          id: 'edge-1',
          source: 'start-1',
          target: 'http-1',
        },
        {
          id: 'edge-2',
          source: 'http-1',
          target: 'http-2',
        },
        {
          id: 'edge-3',
          source: 'http-2',
          target: 'http-1',
        },
        {
          id: 'edge-4',
          source: 'http-2',
          target: 'end-1',
        },
      ],
    );

    expect(result.valid).toBe(false);

    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'CYCLE_DETECTED',
        }),
      ]),
    );
  });

  it('accepts multiple End nodes when every branch terminates correctly', () => {
    const result = validateWorkflowGraph(
      [
        {
          id: 'start-1',
          type: 'start',
        },
        {
          id: 'http-1',
          type: 'httpRequest',
        },
        {
          id: 'end-success',
          type: 'end',
        },
        {
          id: 'end-secondary',
          type: 'end',
        },
      ],
      [
        {
          id: 'edge-1',
          source: 'start-1',
          target: 'http-1',
        },
        {
          id: 'edge-2',
          source: 'http-1',
          target: 'end-success',
        },
        {
          id: 'edge-3',
          source: 'http-1',
          target: 'end-secondary',
        },
      ],
    );

    expect(result).toEqual({
      valid: true,
      issues: [],
    });
  });

  it('accepts Start -> End as a structurally valid workflow', () => {
    const result = validateWorkflowGraph(
      [
        {
          id: 'start-1',
          type: 'start',
        },
        {
          id: 'end-1',
          type: 'end',
        },
      ],
      [
        {
          id: 'edge-1',
          source: 'start-1',
          target: 'end-1',
        },
      ],
    );

    expect(result).toEqual({
      valid: true,
      issues: [],
    });
  });
});