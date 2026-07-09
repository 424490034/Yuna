import { hostApiFetch } from '../../lib/host-api';
import type { RawMessage } from './types';

/** 从本地 transcript 读取会话历史兜底 */
export async function loadSessionTranscriptFallback(
  sessionKey: string,
  limit = 200,
): Promise<RawMessage[]> {
  try {
    const params = new URLSearchParams({ sessionKey, limit: String(limit) });
    const response = await hostApiFetch<{ messages?: RawMessage[] }>(
      `/api/sessions/transcript?${params.toString()}`,
    );
    return Array.isArray(response.messages) ? response.messages : [];
  } catch (error) {
    console.warn('[chat.history] transcript fallback failed:', error);
    return [];
  }
}
