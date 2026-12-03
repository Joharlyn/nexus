export const NEXUS_NODE_MIME =
  'application/nexus-node-type';

export type HttpMethod =
  | 'GET'
  | 'POST'
  | 'PUT'
  | 'PATCH'
  | 'DELETE';

export type NexusNodeType =
  | 'start'
  | 'httpRequest'
  | 'condition'
  | 'end';

export type StartNodeData = {
  label: string;
};

export type EndNodeData = {
  label: string;
};

export type HttpRequestNodeData = {
  label: string;
  apiId: string;
  endpointId: string;
  apiName?: string;
  method?: HttpMethod;
  path?: string;
  baseUrl?: string;
};

export function isNexusNodeType(
  value: string,
): value is NexusNodeType {
  return (
    value === 'start' ||
    value === 'httpRequest' ||
    value === 'condition' ||
    value === 'end'
  );
}