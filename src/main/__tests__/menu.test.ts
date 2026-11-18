import type { BrowserWindow, MenuItemConstructorOptions } from 'electron';

/** 菜单构建器实例 */
let menuBuilder: import('../menu').default;

jest.mock('electron', () => ({
  Menu: {
    buildFromTemplate: jest.fn((template: unknown) => template),
    setApplicationMenu: jest.fn(),
  },
  app: {
    name: 'Yuna',
    showAboutPanel: jest.fn(),
  },
  shell: {
    openExternal: jest.fn(),
  },
}));

describe('application menu', () => {
  /** 模拟窗口 */
  const windowMock = {
    isDestroyed: () => false,
    show: jest.fn(),
    focus: jest.fn(),
    webContents: {
      on: jest.fn(),
      send: jest.fn(),
      inspectElement: jest.fn(),
    },
  } as unknown as BrowserWindow;

  beforeAll(async () => {
    const module = await import('../menu');
    menuBuilder = new module.default(windowMock);
  });

  beforeEach(() => {
    const send = windowMock.webContents.send as unknown as jest.Mock;
    const show = windowMock.show as unknown as jest.Mock;
    const focus = windowMock.focus as unknown as jest.Mock;
    send.mockClear();
    show.mockClear();
    focus.mockClear();
  });

  it('文件菜单发送新建下载入口', () => {
    const template = menuBuilder.buildDefaultTemplate();
    const fileMenu = template.find((item) => item.label === '文件');
    const submenu = fileMenu?.submenu as MenuItemConstructorOptions[];
    submenu[0]?.click?.(
      undefined as never,
      undefined as never,
      undefined as never,
    );
    expect(windowMock.show).toHaveBeenCalled();
    expect(windowMock.focus).toHaveBeenCalled();
    expect(windowMock.webContents.send).toHaveBeenCalledWith(
      'download-center-ingress',
      { kind: 'add', mode: 'links' },
    );
  });

  it('设置菜单发送设置页入口', () => {
    const template = menuBuilder.buildDefaultTemplate();
    const fileMenu = template.find((item) => item.label === '文件');
    const submenu = fileMenu?.submenu as MenuItemConstructorOptions[];
    const settings = submenu.find((item) => item.label === '设置');
    settings?.click?.(
      undefined as never,
      undefined as never,
      undefined as never,
    );
    expect(windowMock.webContents.send).toHaveBeenCalledWith(
      'download-center-ingress',
      { kind: 'navigate', navKey: 'settings' },
    );
  });
});
