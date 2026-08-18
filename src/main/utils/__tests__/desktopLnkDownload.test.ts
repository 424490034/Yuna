// info downloadDesktopLnkIcon 辅助函数测试（dedupeByTarget 桌面优先去重）

import { dedupeByTarget } from '../desktopLnk';
import { LnkFiles } from '../nodeServer/types/desktopLnk';

// info mock logger + folderAssets，阻断 desktopLnk 依赖链中的 AI 运行时深链（ESM 解析）
jest.mock('../logger', () => ({
  debugLogger: jest.fn(),
}));
jest.mock('../../config/folderAssets', () => ({
  EXE_ICON_PATH: '',
}));
// info mock 快捷方式解析与图标提取（阻断 -> config/config 与 -> native/icon 深链）
jest.mock('../win-lnk-parser', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../file-icon-extractor', () => ({ __esModule: true, default: jest.fn() }));

// 构造 LnkFiles 测试对象
const f = (p: string, t: string): LnkFiles => ({
  lnkPath: p,
  name: p,
  iconPath: 'i',
  id: `id:${p}`,
  targetPath: t,
});

describe('dedupeByTarget', () => {
  // info 桌面优先：首个出现的 target 保留（桌面在列表前部）
  it('桌面优先：首个出现的 target 保留', () => {
    const list = [
      f('C:\\Desktop\\WeChat.lnk', 'C:\\Program Files\\WeChat\\WeChat.exe'),
      f('C:\\StartMenu\\WeChat.lnk', 'C:\\Program Files\\WeChat\\WeChat.exe'),
    ];
    const out = dedupeByTarget(list);
    expect(out.map((i) => i.lnkPath)).toEqual(['C:\\Desktop\\WeChat.lnk']);
  });

  // info 空 target 不参与去重，全部保留
  it('空 target 不参与去重，全部保留', () => {
    const list = [f('C:\\a.lnk', ''), f('C:\\b.lnk', '')];
    expect(dedupeByTarget(list)).toHaveLength(2);
  });

  // info 不同 target 全部保留
  it('不同 target 全部保留', () => {
    const list = [
      f('C:\\a.lnk', 'C:\\a.exe'),
      f('C:\\b.lnk', 'C:\\b.exe'),
    ];
    expect(dedupeByTarget(list)).toHaveLength(2);
  });
});