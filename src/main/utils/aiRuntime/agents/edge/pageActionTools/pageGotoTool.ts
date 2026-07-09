// info F41-Edge AI 引擎替换为 AutoPilot：goto 导航工具
// info 直接在当前 tab 执行页面导航（不走 IPC/RPC，主进程 wc.loadURL）

import type { AnyAgentTool } from '../../../../ai/tools/_shared/toolTypes';
import { pageGotoSchema } from './pageActionSchemas';
import type { PageGotoParams } from './pageActionSchemas';
import { autoPilotBridge } from '../autoPilotBridge';
import { getActiveWebContents } from './autopilotDomTools';

const pageGotoTool: AnyAgentTool<PageGotoParams> = {
  name: 'page_goto',
  description:
    '在当前标签页中直接导航到指定的 URL。' +
    '比 open_tab + switch_tab 更高效，无需创建新标签页即可完成页面跳转。' +
    '导航完成后页面自动刷新，可继续操作。' +
    '优先使用此工具而非 open_tab。',
  parameters: pageGotoSchema,
  category: 'browser',
  execute: async (params: PageGotoParams) => {
    const wc = await getActiveWebContents();
    if (!wc) {
      return JSON.stringify({ success: false, error: '当前会话无可用 webContents' });
    }
    try {
      const result = await autoPilotBridge.executeNavigate(wc.id, 'goto', params.url);
      return JSON.stringify(result);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      return JSON.stringify({
        success: false,
        error: `导航失败: ${errMsg}`,
      });
    }
  },
};

export { pageGotoTool };
