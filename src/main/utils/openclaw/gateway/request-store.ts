export interface PendingGatewayRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timeout: NodeJS.Timeout;
  method: string;
  startedAt: number;
}

export function clearPendingGatewayRequests(
  pendingRequests: Map<string, PendingGatewayRequest>,
  error: Error,
): void {
  for (const [, request] of pendingRequests) {
    clearTimeout(request.timeout);
    request.reject(error);
  }
  pendingRequests.clear();
}

export function resolvePendingGatewayRequest(
  pendingRequests: Map<string, PendingGatewayRequest>,
  id: string,
  value: unknown,
): PendingGatewayRequest | null {
  const request = pendingRequests.get(id);
  if (!request) return null;
  clearTimeout(request.timeout);
  pendingRequests.delete(id);
  request.resolve(value);
  return request;
}

export function rejectPendingGatewayRequest(
  pendingRequests: Map<string, PendingGatewayRequest>,
  id: string,
  error: Error,
): PendingGatewayRequest | null {
  const request = pendingRequests.get(id);
  if (!request) return null;
  clearTimeout(request.timeout);
  pendingRequests.delete(id);
  request.reject(error);
  return request;
}
