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

  /** 查找菜单项 */
  const findItem = (
    template: MenuItemConstructorOptions[],
    menuLabel: string,
    itemLabel: string,
  ) => {
    const menu = template.find((item) => item.label === menuLabel);
    const submenu = menu?.submenu as MenuItemConstructorOptions[];
    return submenu.find((item) => item.label === itemLabel);
  };

  /** 点击菜单项 */
  const click = (item?: MenuItemConstructorOptions) => {
    item?.click?.(undefined as never, undefined as never, undefined as never);
  };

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
    menuBuilder.applyCommandState({
      bindings: {},
      context: { navKey: 'downloads' },
    });
  });

  it('文件菜单按命令目录发送新建下载入口', () => {
    const template = menuBuilder.buildDefaultTemplate();
    click(findItem(template, '文件', '新建下载'));
    expect(windowMock.show).toHaveBeenCalled();
    expect(windowMock.focus).toHaveBeenCalled();
    expect(windowMock.webContents.send).toHaveBeenCalledWith(
      'download-center-ingress',
      { kind: 'command', commandId: 'app.new-task' },
    );
  });

  it('设置菜单发送设置命令', () => {
    const template = menuBuilder.buildDefaultTemplate();
    click(findItem(template, '文件', '设置'));
    expect(windowMock.webContents.send).toHaveBeenCalledWith(
      'download-center-ingress',
      { kind: 'command', commandId: 'app.settings' },
    );
  });

  it('任务菜单按上下文切换启用态', () => {
    menuBuilder.applyCommandState({
      bindings: {},
      context: { navKey: 'downloads', hasTask: false, canPause: false },
    });
    let template = menuBuilder.buildDefaultTemplate();
    expect(findItem(template, '任务', '暂停任务')?.enabled).toBe(false);

    menuBuilder.applyCommandState({
      bindings: {},
      context: { navKey: 'downloads', hasTask: true, canPause: true },
    });
    template = menuBuilder.buildDefaultTemplate();
    expect(findItem(template, '任务', '暂停任务')?.enabled).toBe(true);
    expect(findItem(template, '任务', '移除任务')?.enabled).toBe(true);
  });

  it('自定义快捷键覆盖菜单加速键', () => {
    menuBuilder.applyCommandState({
      bindings: {
        'app.new-task': 'CmdOrCtrl+Alt+N',
        'task.copy-link': null,
      },
      context: { navKey: 'downloads' },
    });
    const template = menuBuilder.buildDefaultTemplate();
    expect(findItem(template, '文件', '新建下载')?.accelerator).toBe(
      'CmdOrCtrl+Alt+N',
    );
    expect(findItem(template, '任务', '复制任务链接')?.accelerator).toBe(
      undefined,
    );
    expect(findItem(template, '任务', '移除任务')?.accelerator).toBe(undefined);
  });

  it('文本编辑快捷键不注册到原生菜单', () => {
    menuBuilder.applyCommandState({
      bindings: { 'app.new-task': 'Delete' },
      context: { navKey: 'downloads' },
    });
    const template = menuBuilder.buildDefaultTemplate();
    expect(findItem(template, '文件', '新建下载')?.accelerator).toBe(undefined);
  });
});
