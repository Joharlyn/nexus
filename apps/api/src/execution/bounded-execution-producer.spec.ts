import { EXECUTION_JOB_NAME } from '@nexus/execution-engine';
import { BoundedExecutionProducer, ENQUEUE_DEADLINE_MS } from './bounded-execution-producer';

const message = 'Execution queue acknowledgment was not confirmed.';
function deferred() {
  let resolve!: (value: unknown) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<unknown>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function fixture() {
  const ready = deferred();
  const job = deferred();
  const queue = {
    waitUntilReady: jest.fn(() => ready.promise),
    add: jest.fn(() => job.promise),
  };
  const producer = new BoundedExecutionProducer(queue);
  const initialize = async () => {
    ready.resolve(undefined);
    await jest.advanceTimersByTimeAsync(0);
  };
  return { ready, job, queue, producer, initialize };
}

describe('BoundedExecutionProducer', () => {
  beforeEach(() => { jest.useFakeTimers(); });
  afterEach(() => { jest.useRealTimers(); });

  it('fails before initialization without scheduling an add, then accepts a ready queue', async () => {
    const f = fixture();
    await expect(f.producer.enqueue('before-ready')).rejects.toThrow(message);
    expect(f.queue.add).not.toHaveBeenCalled();
    await f.initialize();
    f.job.resolve(undefined);
    await expect(f.producer.enqueue('after-ready')).resolves.toBeUndefined();
    expect(f.queue.waitUntilReady).toHaveBeenCalledTimes(1);
    expect(f.queue.add).toHaveBeenCalledTimes(1);
  });

  it('uses the existing deterministic job identity and clears the deadline after success', async () => {
    const f = fixture(); await f.initialize();
    f.job.resolve({ id: 'execution-1' });
    await expect(f.producer.enqueue('execution-1')).resolves.toBeUndefined();
    expect(f.queue.add).toHaveBeenCalledWith(EXECUTION_JOB_NAME, { executionId: 'execution-1' }, { jobId: 'execution-1', removeOnComplete: true });
    expect(jest.getTimerCount()).toBe(0);
  });

  it('sanitizes a rejected add and clears the deadline', async () => {
    const f = fixture(); await f.initialize();
    f.queue.add.mockRejectedValueOnce(new Error('private Redis diagnostic'));
    await expect(f.producer.enqueue('execution-1')).rejects.toThrow(message);
    expect(jest.getTimerCount()).toBe(0);
    expect(f.queue.add).toHaveBeenCalledTimes(1);
  });

  it('sanitizes a synchronous add exception', async () => {
    const f = fixture(); await f.initialize();
    f.queue.add.mockImplementationOnce(() => { throw new Error('private driver diagnostic'); });
    await expect(f.producer.enqueue('execution-1')).rejects.toThrow(message);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('rejects an unresolved add at the deadline without retrying, even if it later succeeds', async () => {
    const f = fixture(); await f.initialize();
    const result = f.producer.enqueue('execution-1');
    const rejected = expect(result).rejects.toThrow(message);
    let settled = false;
    void result.then(() => { settled = true; }, () => { settled = true; });
    await jest.advanceTimersByTimeAsync(ENQUEUE_DEADLINE_MS - 1);
    expect(settled).toBe(false);
    expect(jest.getTimerCount()).toBe(1);
    await jest.advanceTimersByTimeAsync(1);
    await rejected;
    f.job.resolve({ id: 'execution-1' });
    await jest.advanceTimersByTimeAsync(0);
    expect(f.queue.add).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('observes a late rejection without another add or an unhandled rejection', async () => {
    const f = fixture(); await f.initialize();
    const rejected = expect(f.producer.enqueue('execution-1')).rejects.toThrow(message);
    await jest.advanceTimersByTimeAsync(ENQUEUE_DEADLINE_MS);
    await rejected;
    f.job.reject(new Error('late private failure'));
    await jest.advanceTimersByTimeAsync(0);
    expect(f.queue.add).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('fails closed if initialization rejects and never schedules an add', async () => {
    const f = fixture();
    f.ready.reject(new Error('private initial failure'));
    await jest.advanceTimersByTimeAsync(0);
    await expect(f.producer.enqueue('execution-1')).rejects.toThrow(message);
    expect(f.queue.add).not.toHaveBeenCalled();
  });

  it('does not accept new work after stop, even if initialization finishes late', async () => {
    const f = fixture();
    f.producer.stop();
    await f.initialize();
    await expect(f.producer.enqueue('execution-1')).rejects.toThrow(message);
    expect(f.queue.add).not.toHaveBeenCalled();
  });

  it('keeps independent deadlines for concurrent requests', async () => {
    const f = fixture(); await f.initialize();
    const second = deferred();
    f.queue.add.mockReturnValueOnce(f.job.promise).mockReturnValueOnce(second.promise);
    const firstResult = expect(f.producer.enqueue('first')).rejects.toThrow(message);
    await jest.advanceTimersByTimeAsync(1_000);
    const secondResult = f.producer.enqueue('second');
    await jest.advanceTimersByTimeAsync(4_000);
    await firstResult;
    second.resolve(undefined);
    await expect(secondResult).resolves.toBeUndefined();
    expect(f.queue.add).toHaveBeenCalledTimes(2);
    expect(jest.getTimerCount()).toBe(0);
    f.job.resolve(undefined);
  });
});
