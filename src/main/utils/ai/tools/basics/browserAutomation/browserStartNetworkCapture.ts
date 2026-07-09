import * as z from 'zod';
import type { AnyAgentTool } from '../../_shared/toolTypes';
import { getSessionOrThrow, installNetworkListeners } from './shared';

/** browserStartNetworkCapture 工具参数类型 */
type BrowserStartNetworkCaptureParams = {
  browserId: string;
  reset: boolean;
};

/** 参数定义 */
const parameters = z.object({
  browserId: z.string().describe('browserOpen 返回的 browserId'),
  reset: z.boolean().default(true).describe('是否清空历史抓包数据（默认 true）'),
});

/** 开始网络抓包工具 */
export const browserStartNetworkCapture: AnyAgentTool<BrowserStartNetworkCaptureParams> = {
  name: 'browserStartNetworkCapture',
  description: '开始抓包（记录该浏览器会话的网络请求与响应摘要）。',
  parameters,
  execute: async (params: BrowserStartNetworkCaptureParams) => {
    const { browserId, reset } = params;

    try {
      const s = getSessionOrThrow(browserId);
      installNetworkListeners(s);
      s.capturing = true;
      s.startedAt = new Date().toISOString();
      if (reset) s.requests.clear();
      return { status: 'success', browserId, startedAt: s.startedAt };
    } catch (error) {
      if (error instanceof Error) return `开始抓包失败: ${error.message}`;
      return `开始抓包失败: ${String(error)}`;
    }
  },
};
