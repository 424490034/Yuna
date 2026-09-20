// info 主 Agent 工具池解析器测试
// info 覆盖：edge/wallpaper/app/desktop 子代理工具池含 base 基础工具集（回归防护）、system 保持空池
// info baseTools/edge 工具工厂引用链含窗口与 Playwright 装配等重依赖，测试中以最小桩替换

import type { AnyAgentTool } from '../../../../ai/tools/_shared/toolTypes';

/** 构造最小工具桩 */
function stubTool(name: string): AnyAgentTool {
  return {
    name,
    description: `stub ${name}`,
    execute: async () => ({ status: 'ok' }),
  } as unknown as AnyAgentTool;
}

/** base 工具桩名单 */
const BASE_TOOL_NAMES = ['executeCommand', 'readFile', 'writeFile', 'deletePath'];

jest.mock('../../shared/baseTools', () => ({
  __esModule: true,
  getBaseTools: () => BASE_TOOL_NAMES.map(stubTool),
}));

jest.mock('../../terminal/terminalTools', () => ({
  __esModule: true,
  getTerminalAiTools: () => [stubTool('writeCommand'), stubTool('readTerminalOutput')],
}));

jest.mock('../../wallpaper/wallpaperTools', () => ({
  __esModule: true,
  getWallpaperAiTools: () => [
    stubTool('queryWallpaperList'),
    stubTool('switchWallpaper'),
    stubTool('batchAddWallpapers'),
    stubTool('getWallpaperSettings'),
    stubTool('editWallpaperSetting'),
  ],
}));

jest.mock('../../edge/edgePlaywright/tools', () => ({
  __esModule: true,
  createEdgeBrowserTools: () => [stubTool('page_read_page'), stubTool('page_click_element')],
}));

jest.mock('../../edge/edgePlaywright/edgePlaywrightWire', () => ({
  __esModule: true,
  getEdgePlaywrightService: () => ({}),
}));

import { getCallerAgentTools } from '../callerToolResolver';

describe('getCallerAgentTools', () => {
  it('edge 子代理工具池 = base + 浏览器工具（重构回归防护）', () => {
    const tools = getCallerAgentTools('edge');
    const names = tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['executeCommand', 'readFile', 'page_read_page', 'page_click_element']));
  });

  it('wallpaper 子代理工具池 = base + 壁纸专有（此前空池导致 spawn 断裂）', () => {
    const tools = getCallerAgentTools('wallpaper');
    const names = tools.map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining(['executeCommand', 'writeFile', 'queryWallpaperList', 'switchWallpaper']),
    );
  });

  it('app/desktop 子代理工具池提供 base 基础工具集', () => {
    for (const caller of ['app', 'desktop'] as const) {
      const names = getCallerAgentTools(caller).map((t) => t.name);
      expect(names).toEqual(expect.arrayContaining(['executeCommand', 'readFile']));
    }
  });

  it('system 保持空池（无实际主 Agent 面）', () => {
    expect(getCallerAgentTools('system')).toEqual([]);
  });

  it('terminal 透传 getTerminalAiTools（base + 终端专有，详见 terminalTools 注入测试）', () => {
    const names = getCallerAgentTools('terminal').map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['writeCommand', 'readTerminalOutput']));
  });
});
