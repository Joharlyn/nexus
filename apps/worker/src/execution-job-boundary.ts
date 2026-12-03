/** Raw infrastructure errors must not become BullMQ failedReason or stack traces. */
export async function runExecutionJob(engine: { run(id: string): Promise<void> }, executionId: unknown): Promise<{ executionId: string }> {
  if (typeof executionId !== 'string' || !executionId) throw new Error('Execution job does not contain a valid executionId.');
  try {
    await engine.run(executionId);
    return { executionId };
  } catch {
    // Preserve failure semantics; never attach the original cause.
    throw new Error('Execution job failed.');
  }
}
