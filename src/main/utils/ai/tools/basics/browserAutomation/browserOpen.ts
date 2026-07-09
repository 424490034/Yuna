import * as z from 'zod';
import type { AnyAgentTool } from '../../_shared/toolTypes';
import { BrowserWindow, session } from 'electron';
import { randomUUID } from 'node:crypto';
import {
  type BrowserSessionState,
  type CapturedItem,
  safeRemoveNetworkListeners,
  sessions,
} from './shared';

/** browserOpen 工具参数类型 */
type BrowserOpenParams = {
  visible: boolean;
  width: number;
  height: number;
  userAgent?: string;
  allowPrivateNetwork: boolean;
};

/** 参数定义 */
const parameters = z.object({
  visible: z.boolean().default(true).describe('是否显示浏览器窗口（默认显示，便于登录/验证码）'),
  width: z.number().default(1200).describe('窗口宽度'),
  height: z.number().default(800).describe('窗口高度'),
  userAgent: z.string().describe('自定义 User-Agent').optional(),
  allowPrivateNetwork: z.boolean().default(false).describe('是否允许访问本机/内网地址（默认不允许）'),
});

/** 打开浏览器窗口工具 */
export const browserOpen: AnyAgentTool<BrowserOpenParams> = {
  name: 'browserOpen',
  description:
    '打开一个可控浏览器窗口（Electron BrowserWindow），用于后续自动化导航、抓包与下载。',
  parameters,
  execute: async (params: BrowserOpenParams) => {
    const { visible, width, height, userAgent, allowPrivateNetwork } = params;

    try {
      const id = randomUUID();
      const partition = `ai-browser-${id}`;
      const ses = session.fromPartition(partition);

      const win = new BrowserWindow({
        width,
        height,
        show: visible,
        webPreferences: {
          session: ses,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          webSecurity: true,
          devTools: false,
          backgroundThrottling: false,
        },
      });
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      if (userAgent) win.webContents.setUserAgent(userAgent);

      const state: BrowserSessionState = {
        id,
        partition,
        win,
        capturing: false,
        requests: new Map<number, CapturedItem>(),
        startedAt: null,
        allowPrivateNetwork: !!allowPrivateNetwork,
        networkListenerInstalled: false,
      };
      sessions.set(id, state);

      win.on('closed', () => {
        try {
          safeRemoveNetworkListeners(state);
        } catch {
          void 0;
        }
        sessions.delete(id);
      });

      return { status: 'success', browserId: id };
    } catch (error) {
      if (error instanceof Error) return `打开浏览器失败: ${error.message}`;
      return `打开浏览器失败: ${String(error)}`;
    }
  },
};
