import * as z from 'zod';
import type { AnyAgentTool } from '../../_shared/toolTypes';
import { getSessionOrThrow, safeRemoveNetworkListeners } from './shared';

/** browserStopNetworkCapture 工具参数类型 */
type BrowserStopNetworkCaptureParams = {
  browserId: string;
  stopListening: boolean;
};

/** 参数定义 */
const parameters = z.object({
  browserId: z.string().describe('browserOpen 返回的 browserId'),
  stopListening: z.boolean().default(false).describe('是否移除抓包监听（默认 false，便于继续抓下一页）'),
});

/** 停止网络抓包工具 */
export const browserStopNetworkCapture: AnyAgentTool<BrowserStopNetworkCaptureParams> = {
  name: 'browserStopNetworkCapture',
  description: '停止抓包并返回抓包结果。',
  parameters,
  execute: async (params: BrowserStopNetworkCaptureParams) => {
    const { browserId, stopListening } = params;

    try {
      const s = getSessionOrThrow(browserId);
      s.capturing = false;
      const items = Array.from(s.requests.values()).sort((a, b) => a.id - b.id);

      if (stopListening) safeRemoveNetworkListeners(s);

      const summary = items.reduce(
        (acc, it) => {
          const key = it.resourceType || 'other';
          acc.byType[key] = (acc.byType[key] ?? 0) + 1;
          if (typeof it.statusCode === 'number') {
            const cat = `${Math.floor(it.statusCode / 100)}xx`;
            acc.byStatus[cat] = (acc.byStatus[cat] ?? 0) + 1;
          }
          return acc;
        },
        {
          count: items.length,
          byType: {} as Record<string, number>,
          byStatus: {} as Record<string, number>,
        },
      );

      return {
        status: 'success',
        browserId,
        startedAt: s.startedAt,
        endedAt: new Date().toISOString(),
        summary,
        items,
      };
    } catch (error) {
      if (error instanceof Error) return `停止抓包失败: ${error.message}`;
      return `停止抓包失败: ${String(error)}`;
    }
  },
};
