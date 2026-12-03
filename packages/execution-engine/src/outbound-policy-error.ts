/** Shared typed boundary between the worker transport and execution engine. */
export class OutboundPolicyError extends Error {
  constructor() {
    super('HTTP destination is not permitted by the outbound network policy.');
    this.name = 'OutboundPolicyError';
  }
}
