import * as z from 'zod';
import type { AnyAgentTool } from '../../_shared/toolTypes';
import { ensureUrlAllowed, getSessionOrThrow, waitForLoad } from './shared';

/** browserNavigate 工具参数类型 */
type BrowserNavigateParams = {
  browserId: string;
  url: string;
  waitUntil?: 'dom-ready' | 'load';
  timeoutMs: number;
  extraWaitMs: number;
  allowPrivateNetwork?: boolean;
};

/** 参数定义 */
const parameters = z.object({
  browserId: z.string().describe('browserOpen 返回的 browserId'),
  url: z.string().describe('要访问的 URL（http/https）'),
  waitUntil: z.enum(['dom-ready', 'load']).describe('等待时机').optional(),
  timeoutMs: z.number().default(30000).describe('超时时间（毫秒）'),
  extraWaitMs: z.number().default(800).describe('额外等待（毫秒）'),
  allowPrivateNetwork: z.boolean().describe('覆盖 browserOpen 的内网访问策略（不传则沿用）').optional(),
});

/** 浏览器导航工具 */
export const browserNavigate: AnyAgentTool<BrowserNavigateParams> = {
  name: 'browserNavigate',
  description: '在已打开的浏览器会话中导航到指定 URL。',
  parameters,
  execute: async (params: BrowserNavigateParams) => {
    const {
      browserId,
      url,
      waitUntil,
      timeoutMs,
      extraWaitMs,
      allowPrivateNetwork,
    } = params;

    try {
      const s = getSessionOrThrow(browserId);
      const allow =
        typeof allowPrivateNetwork === 'boolean'
          ? allowPrivateNetwork
          : s.allowPrivateNetwork;
      await ensureUrlAllowed(url, allow);

      void s.win.webContents.loadURL(url);
      await waitForLoad(s.win, waitUntil ?? 'load', timeoutMs);
      if (extraWaitMs > 0) {
        await new Promise((r) => setTimeout(r, extraWaitMs));
      }

      const finalUrl = s.win.webContents.getURL();
      const title = s.win.getTitle();
      return { status: 'success', browserId, finalUrl, title };
    } catch (error) {
      if (error instanceof Error) return `导航失败: ${error.message}`;
      return `导航失败: ${String(error)}`;
    }
  },
};
