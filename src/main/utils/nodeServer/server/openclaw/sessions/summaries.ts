import type { LogicFuncProps } from '../../../router';
import { getGatewayManager } from '../instance';

/** 会话摘要信息 */
interface SessionSummary {
  sessionKey: string;
  firstUserText: string | null;
  lastTimestamp: number | null;
  workspacePath: string | null;
  heartbeatOnly?: boolean;
}

/** 批量获取会话摘要 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const body = (requestBody.body || requestBody) as { sessionKeys?: string[] };
  const sessionKeys = Array.isArray(body.sessionKeys)
    ? body.sessionKeys.filter((value): value is string => typeof value === 'string' && value.startsWith('agent:'))
    : [];

  if (sessionKeys.length === 0) {
    return { success: true, summaries: [] };
  }

  const manager = getGatewayManager();
  if (!manager.isConnected()) {
    return { success: true, summaries: sessionKeys.map((sessionKey) => ({
      sessionKey,
      firstUserText: null,
      lastTimestamp: null,
      workspacePath: null,
    })) };
  }

  try {
    // 批量获取会话摘要，通过 Gateway RPC 并行请求
    const summaries = await Promise.all(
      sessionKeys.map(async (sessionKey) => {
        try {
          const result = await manager.rpc('sessions.preview', { sessionKey }, 8000) as Record<string, unknown> | unknown[];
          const messages = Array.isArray(result)
            ? result as Array<{ role: string; content?: string; createdAt?: string; timestamp?: number }>
            : ((result as Record<string, unknown>)?.messages ?? []) as Array<{ role: string; content?: string; createdAt?: string; timestamp?: number }>;

          let firstUserText: string | null = null;
          let lastTimestamp: number | null = null;

          for (const msg of messages) {
            if (msg.createdAt || msg.timestamp) {
              const ts = new Date(msg.createdAt || msg.timestamp || 0).getTime();
              if (ts > 0 && (lastTimestamp === null || ts > lastTimestamp)) {
                lastTimestamp = ts;
              }
            }
            if (firstUserText === null && msg.role === 'user' && msg.content) {
              // 提取纯文本内容
              const text = typeof msg.content === 'string' ? msg.content.trim() : '';
              if (text && !text.startsWith('[Working directory:') && text.length > 0) {
                firstUserText = text;
              }
            }
          }

          return {
            sessionKey,
            firstUserText,
            lastTimestamp,
            workspacePath: null,
          } as SessionSummary;
        } catch {
          return {
            sessionKey,
            firstUserText: null,
            lastTimestamp: null,
            workspacePath: null,
          } as SessionSummary;
        }
      }),
    );

    return { success: true, summaries };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}