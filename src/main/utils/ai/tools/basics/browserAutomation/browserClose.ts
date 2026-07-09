import * as z from 'zod';
import type { AnyAgentTool } from '../../_shared/toolTypes';
import {
  getSessionOrThrow,
  safeRemoveNetworkListeners,
  sessions,
} from './shared';

/** browserClose 工具参数类型 */
type BrowserCloseParams = {
  browserId: string;
};

/** 参数定义 */
const parameters = z.object({
  browserId: z.string().describe('browserOpen 返回的 browserId'),
});

/** 关闭浏览器会话工具 */
export const browserClose: AnyAgentTool<BrowserCloseParams> = {
  name: 'browserClose',
  description: '关闭浏览器会话并释放资源。',
  parameters,
  execute: async (params: BrowserCloseParams) => {
    const { browserId } = params;

    try {
      const s = getSessionOrThrow(browserId);
      safeRemoveNetworkListeners(s);

      try {
        s.win.destroy();
      } catch {
        void 0;
      }

      sessions.delete(browserId);
      return { status: 'success', browserId };
    } catch (error) {
      if (error instanceof Error) return `关闭失败: ${error.message}`;
      return `关闭失败: ${String(error)}`;
    }
  },
};
