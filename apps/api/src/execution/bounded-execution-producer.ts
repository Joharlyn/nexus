import {
  EXECUTION_JOB_NAME,
  type ExecutionJobData,
} from '@nexus/execution-engine';

export const ENQUEUE_DEADLINE_MS = 5_000;
const UNCONFIRMED = 'Execution queue acknowledgment was not confirmed.';

type ProducerQueue = {
  waitUntilReady(): Promise<unknown>;
  add(name: typeof EXECUTION_JOB_NAME, data: ExecutionJobData, options: {
    jobId: string;
    removeOnComplete: true;
  }): Promise<unknown>;
};

/** Bound the producer's acknowledgment, not the execution or the Redis server. */
export class BoundedExecutionProducer {
  private initialized = false;
  private stopped = false;

  constructor(private readonly queue: ProducerQueue) {
    // Observe initialization once, rather than adding a waiting promise per HTTP request.
    void Promise.resolve().then(() => queue.waitUntilReady()).then(
      () => { this.initialized = true; },
      () => { this.initialized = false; },
    );
  }

  stop(): void {
    this.stopped = true;
  }

  async enqueue(executionId: string): Promise<void> {
    if (!this.initialized || this.stopped) throw new Error(UNCONFIRMED);

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const deadline = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(UNCONFIRMED)), ENQUEUE_DEADLINE_MS);
      });
      // Race observes even late rejection; it does not cancel a command already sent.
      await Promise.race([
        deadline,
        Promise.resolve().then(() => this.queue.add(
          EXECUTION_JOB_NAME,
          { executionId },
          { jobId: executionId, removeOnComplete: true },
        )),
      ]);
    } catch {
      // Never expose driver arguments, URLs or connection diagnostics.
      throw new Error(UNCONFIRMED);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
}
