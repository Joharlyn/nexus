export type VersionSummary = {
  id: string;
  version: number;
  revision: number;
  status: 'DRAFT' | 'PUBLISHED';
  publishedAt: string | null;
};

const validId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const integer = (value: unknown, minimum: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= minimum && value <= 2147483647;
export function readVersionSummary(input: unknown): VersionSummary {
  if (!input || typeof input !== 'object') throw new Error('Invalid workflow version.');
  const v = input as Record<string, unknown>;
  if (!validId(v.id) || !integer(v.version, 1) || !integer(v.revision, 0) ||
    (v.status !== 'DRAFT' && v.status !== 'PUBLISHED') ||
    (v.status === 'DRAFT' ? v.publishedAt !== null : typeof v.publishedAt !== 'string' || !Number.isFinite(Date.parse(v.publishedAt)))) {
    throw new Error('Invalid workflow version.');
  }
  return { id: v.id, version: v.version, revision: v.revision, status: v.status, publishedAt: v.publishedAt as string | null };
}
export function selectWorkflowVersion<T extends VersionSummary>(versions: readonly T[], requestedId?: string): T | undefined {
  const ids = new Set<string>(), numbers = new Set<number>();
  let drafts = 0;
  for (const input of versions) {
    const v = readVersionSummary(input);
    if (ids.has(v.id) || numbers.has(v.version) || (v.status === 'DRAFT' && ++drafts > 1)) throw new Error('Invalid workflow version history.');
    ids.add(v.id); numbers.add(v.version);
  }
  if (requestedId !== undefined) {
    const version = versions.find(v => v.id === requestedId);
    if (!version) throw new Error('Requested version is unavailable. Reload the workflow.');
    return version;
  }
  return versions.find(v => v.status === 'DRAFT') ?? [...versions].sort((a, b) => b.version - a.version)[0];
}
export function versionActions(status: VersionSummary['status'], saved: boolean, busy: boolean, hasDraft: boolean) {
  return { canEdit: status === 'DRAFT' && !busy, canPublish: status === 'DRAFT' && saved && !busy,
    canCopy: status === 'PUBLISHED' && !hasDraft && !busy, canRun: status === 'PUBLISHED' && !busy };
}
export function lifecycleRequest(workflowId: string, versionId: string, action: 'publish' | 'copy', revision: number) {
  if (!validId(workflowId) || !validId(versionId) || !integer(revision, 0)) throw new Error('Invalid workflow version. Reload before continuing.');
  if (action === 'publish') return { path: `/workflows/${workflowId}/versions/${versionId}/publish`, body: { expectedRevision: revision } };
  if (action === 'copy') return { path: `/workflows/${workflowId}/versions`, body: { sourceVersionId: versionId } };
  throw new Error('Invalid lifecycle operation.');
}
export function confirmLifecycleResult(input: unknown, action: 'publish' | 'copy', source: VersionSummary): string {
  const v = readVersionSummary(input);
  if (action === 'publish' && v.id === source.id && v.version === source.version && v.revision === source.revision && v.status === 'PUBLISHED') return v.id;
  if (action === 'copy' && v.id !== source.id && v.version > source.version && v.revision === 0 && v.status === 'DRAFT') return v.id;
  throw new Error('Version change could not be confirmed. Reload before trying again.');
}
export function lifecycleError(status: number): string {
  if (status === 409) return 'Version changed, a draft already exists, or registry metadata changed. Reload and review before continuing.';
  if (status === 400) return 'The saved workflow is not ready. Validate and save the draft before publishing.';
  if (status === 403) return 'You do not have permission for this version operation.';
  if (status === 429) return 'Too many requests. Wait before trying again.';
  return 'Version change could not be confirmed. Reload before trying again.';
}

// React Flow changesets are iterable; they are not necessarily arrays.
// Preserve the original batch for the library's apply handler.
export function hasDefinitionChanges(changes: Iterable<{ type: string }>, kind: 'node' | 'edge'): boolean {
  for (const change of changes) {
    if (change.type !== 'select' && !(kind === 'node' && change.type === 'dimensions')) return true;
  }
  return false;
}
