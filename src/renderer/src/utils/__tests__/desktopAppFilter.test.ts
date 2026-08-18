import { LnkFiles } from '../../../../main/utils/nodeServer/types/desktopLnk';
import {
  filterUserInstalledApps,
  isDesktopLnk,
  isDesktopShortcut,
  isSystemTargetPath,
} from '../desktopAppFilter';

// 构造最小 LnkFiles 测试数据
const makeLnk = (overrides: Partial<LnkFiles> = {}): LnkFiles => ({
  lnkPath: 'C:\\Users\\tester\\Desktop\\App.lnk',
  name: 'App',
  iconPath: 'C:\\icons\\app.png',
  id: '1',
  targetPath: 'C:\\Program Files\\App\\app.exe',
  source: 'userDesktop',
  ...overrides,
});

describe('isDesktopShortcut', () => {
  it('用户桌面 lnk 判定为桌面快捷方式', () => {
    expect(isDesktopShortcut('C:\\Users\\tester\\Desktop\\App.lnk')).toBe(true);
  });

  it('公共桌面 lnk 判定为桌面快捷方式', () => {
    expect(isDesktopShortcut('C:\\Users\\Public\\Desktop\\App.lnk')).toBe(true);
  });

  it('OneDrive 重定向桌面 lnk 判定为桌面快捷方式', () => {
    expect(isDesktopShortcut('C:\\Users\\tester\\OneDrive\\Desktop\\App.lnk')).toBe(
      true,
    );
  });

  it('正斜杠路径同样判定为桌面快捷方式', () => {
    expect(isDesktopShortcut('C:/Users/tester/Desktop/App.lnk')).toBe(true);
  });

  it('开始菜单 lnk 判定为桌面快捷方式', () => {
    expect(
      isDesktopShortcut(
        'C:\\Users\\tester\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\App.lnk',
      ),
    ).toBe(false);
  });

  it('公共开始菜单 lnk 判定为非桌面快捷方式', () => {
    expect(
      isDesktopShortcut(
        'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\App.lnk',
      ),
    ).toBe(false);
  });
});

describe('isDesktopLnk', () => {
  it('source 为用户桌面或公共桌面判定为桌面快捷方式', () => {
    expect(
      isDesktopLnk(
        makeLnk({
          lnkPath: 'C:\\Users\\tester\\Desktop\\App.lnk',
          source: 'userDesktop',
        }),
      ),
    ).toBe(true);
    expect(
      isDesktopLnk(
        makeLnk({
          lnkPath: 'C:\\Users\\Public\\Desktop\\App.lnk',
          source: 'publicDesktop',
        }),
      ),
    ).toBe(true);
  });

  it('source 为开始菜单判定为非桌面快捷方式（即使 lnkPath 含 Desktop 段）', () => {
    expect(
      isDesktopLnk(
        makeLnk({
          lnkPath: 'C:\\Users\\tester\\Desktop\\App.lnk',
          source: 'userStartMenu',
        }),
      ),
    ).toBe(false);
  });

  it('桌面重定向到非 Desktop 目录（如 D:\\我的桌面）且带 source 时仍判定为桌面快捷方式', () => {
    expect(
      isDesktopLnk(
        makeLnk({
          lnkPath: 'D:\\我的桌面\\App.lnk',
          source: 'userDesktop',
        }),
      ),
    ).toBe(true);
  });

  it('旧缓存无 source 字段时按 lnkPath 路径兜底判断', () => {
    // 无 source + 标准桌面路径 → 桌面快捷方式
    expect(
      isDesktopLnk(
        makeLnk({ source: undefined, lnkPath: 'C:\\Users\\tester\\Desktop\\App.lnk' }),
      ),
    ).toBe(true);
    // 无 source + 重定向非 Desktop 目录 → 退回目标路径判定
    expect(
      isDesktopLnk(makeLnk({ source: undefined, lnkPath: 'D:\\我的桌面\\App.lnk' })),
    ).toBe(false);
  });
});

describe('isSystemTargetPath', () => {
  it('C:\\Windows 下目标判定为系统路径', () => {
    expect(isSystemTargetPath('C:\\Windows\\System32\\notepad.exe')).toBe(true);
  });

  it('WindowsApps 下目标判定为系统路径', () => {
    expect(
      isSystemTargetPath(
        'C:\\Program Files\\WindowsApps\\Microsoft.WindowsCalculator_8wekyb3d8bbwe\\CalculatorApp.exe',
      ),
    ).toBe(true);
  });

  it('小写路径同样判定为系统路径', () => {
    expect(isSystemTargetPath('c:\\windows\\system32\\notepad.exe')).toBe(true);
  });

  it('Program Files 下用户应用判定为非系统路径', () => {
    expect(isSystemTargetPath('C:\\Program Files\\Google\\Chrome\\chrome.exe')).toBe(
      false,
    );
  });

  it('Program Files (x86) 下应用判定为非系统路径', () => {
    expect(
      isSystemTargetPath('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'),
    ).toBe(false);
  });

  it('非系统盘应用判定为非系统路径', () => {
    expect(isSystemTargetPath('D:\\Tools\\app.exe')).toBe(false);
  });
});

describe('filterUserInstalledApps', () => {
  it('桌面 lnk 快捷方式始终保留（即使目标为系统路径）', () => {
    const list = [
      makeLnk({
        lnkPath: 'C:\\Users\\tester\\Desktop\\回收站.lnk',
        targetPath: 'C:\\Windows\\explorer.exe',
      }),
    ];
    expect(filterUserInstalledApps(list)).toHaveLength(1);
  });

  it('桌面重定向到非 Desktop 目录且带 source 时仍保留（目标系统路径也保留）', () => {
    const list = [
      makeLnk({
        lnkPath: 'D:\\我的桌面\\控制面板.lnk',
        targetPath: 'C:\\Windows\\system32\\control.exe',
        source: 'userDesktop',
      }),
    ];
    expect(filterUserInstalledApps(list)).toHaveLength(1);
  });

  it('开始菜单中目标非系统路径的应用保留', () => {
    const list = [
      makeLnk({
        lnkPath:
          'C:\\Users\\tester\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Chrome.lnk',
        targetPath: 'C:\\Program Files\\Google\\Chrome\\chrome.exe',
        source: 'userStartMenu',
      }),
    ];
    expect(filterUserInstalledApps(list)).toHaveLength(1);
  });

  it('开始菜单中目标为系统路径的应用剔除', () => {
    const list = [
      makeLnk({
        lnkPath:
          'C:\\Users\\tester\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\记事本.lnk',
        targetPath: 'C:\\Windows\\System32\\notepad.exe',
        source: 'userStartMenu',
      }),
    ];
    expect(filterUserInstalledApps(list)).toHaveLength(0);
  });

  it('开始菜单中目标解析失败（空）的应用剔除', () => {
    const list = [
      makeLnk({
        lnkPath:
          'C:\\Users\\tester\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Broken.lnk',
        targetPath: '',
        source: 'userStartMenu',
      }),
    ];
    expect(filterUserInstalledApps(list)).toHaveLength(0);
  });

  it('混合列表按规则保留桌面与用户安装应用', () => {
    const list = [
      makeLnk({
        name: '桌面应用',
        lnkPath: 'C:\\Users\\tester\\Desktop\\桌面应用.lnk',
        targetPath: 'C:\\Program Files\\DesktopApp\\app.exe',
        source: 'userDesktop',
      }),
      makeLnk({
        name: 'Xbox',
        lnkPath:
          'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Xbox.lnk',
        targetPath: 'C:\\Program Files\\WindowsApps\\Xbox\\xbox.exe',
        source: 'publicStartMenu',
      }),
      makeLnk({
        name: 'VS Code',
        lnkPath:
          'C:\\Users\\tester\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\VS Code.lnk',
        targetPath: 'C:\\Users\\tester\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe',
        source: 'userStartMenu',
      }),
    ];
    const result = filterUserInstalledApps(list);
    expect(result).toHaveLength(2);
    expect(result.map((item) => item.name)).toEqual(['桌面应用', 'VS Code']);
  });
});
