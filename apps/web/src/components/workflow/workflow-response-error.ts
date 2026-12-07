/**
 * Preserve workflow API domain diagnostics and the caller's fallback.
 * Only use for the existing workflow clients, not authentication, credentials,
 * endpoint testing or other clients with a fixed-message security contract.
 * Callers remain responsible for HTTP status handling and retry policy.
 */
export async function getWorkflowResponseError(
  response: Response,
  fallback: string,
): Promise<string> {
  try {
    const body: { message?: unknown } | null = await response.json();

    if (typeof body?.message === 'string') {
      return body.message;
    }

    if (Array.isArray(body?.message)) {
      return body.message.join(' ');
    }
  } catch {
    // Preserve the fallback for non-JSON or unreadable responses.
  }

  return fallback;
}
