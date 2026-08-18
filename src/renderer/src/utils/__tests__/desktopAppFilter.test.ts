import { LnkFiles } from '../../../../main/utils/nodeServer/types/desktopLnk';
import { isDesktopLnk, isDesktopShortcut } from '../desktopAppFilter';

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
