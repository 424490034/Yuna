// info yuna 平台窗口登记测试：主窗口/终端集成窗口进入同一窗口表，事件可按 id 投递
import type { BrowserWindow } from 'electron';
import path from 'node:path';

// info electron 仅需类型与常量占位，测试不创建真实窗口
jest.mock('electron', () => ({
  BrowserWindow: class {},
  dialog: {},
  screen: { getPrimaryDisplay: () => ({ bounds: { x: 0, y: 0, width: 1280, height: 800 } }) },
  shell: { openExternal: jest.fn() },
}));

// info 避开主进程入口的真实初始化
jest.mock('../../../../main', () => ({ PreloadPath: '/tmp/preload.js' }));

// info 固定运行环境常量
jest.mock('../../../../config/config', () => ({ appPath: '/tmp/app', isDevelopment: false }));

// info 固定 IPC 通道常量
jest.mock('../../../../consts', () => ({
  IpcMainKey: { IdeWindowOpenParams: 'ide-window-open-params' },
}));

// info 窗口根登记与工作区快照在本测试中不参与断言
jest.mock('../../../nodeServer/server/ideAsync/workspaceWindowRoots', () => ({
  markPlatformWindow: jest.fn(),
  unmarkPlatformWindow: jest.fn(),
  registerWindowRoot: jest.fn(),
  readIdeRootForWindow: jest.fn(() => null),
  readInheritedWorkspaceSeed: jest.fn(() => null),
  readWindowRootEntry: jest.fn(() => null),
  unregisterWindowRoot: jest.fn(),
}));

// info 工作区快照仅需满足宿主登记调用
jest.mock('../../../nodeServer/server/ideAsync/workspaceSnapshot', () => ({
  folderIdentityOf: jest.fn(),
  isUntitledConfigPath: jest.fn(() => false),
  readWorkspaceSnapshotV2: jest.fn(() => ({ root: null })),
  resolveStartupConfigPath: jest.fn(() => null),
  settleStartupUntitledSeedSync: jest.fn(),
  workspaceFileIdentityOf: jest.fn(),
  writeWorkspaceSnapshotV2: jest.fn(),
}));

// info 工作区文件扩展名常量
jest.mock('../../../nodeServer/server/ideAsync/workspaceFileCore', () => ({
  WORKSPACE_FILE_EXT: '.yuna-workspace',
}));

// info 测试用假窗口
interface FakeWindow {
  // info 窗口是否已销毁
  isDestroyed: jest.Mock<boolean, []>;
  // info 关闭窗口
  close: jest.Mock<void, []>;
  // info 注册一次性事件
  once: jest.Mock<void, [string, () => void]>;
  // info 渲染层通道
  webContents: { send: jest.Mock<void, [string, unknown]> };
  // info 触发已关闭事件
  emitClosed: () => void;
}

// info 创建假窗口并记录 closed 回调
const createFakeWindow = (): FakeWindow => {
  // info 一次性事件回调表
  const listeners = new Map<string, () => void>();
  return {
    isDestroyed: jest.fn(() => false),
    close: jest.fn(),
    once: jest.fn((event: string, callback: () => void) => {
      listeners.set(event, callback);
    }),
    webContents: { send: jest.fn() },
    emitClosed: () => {
      listeners.get('closed')?.();
    },
  };
};

// info 把假窗口收敛为 BrowserWindow 类型
const asWindow = (win: FakeWindow): BrowserWindow => win as unknown as BrowserWindow;

describe('yuna 平台窗口登记', () => {
  // info 每例重置模块，隔离窗口注册表
  let yuna: typeof import('../yunaAppWindow');

  beforeEach(async () => {
    jest.resetModules();
    yuna = await import('../yunaAppWindow');
  });

  it('登记后进入窗口表并保留既有 query（hashRouter）', () => {
    // info 窗口根登记桩（resetModules 后重新取当前实例）
    const roots = jest.requireMock('../../../nodeServer/server/ideAsync/workspaceWindowRoots') as {
      markPlatformWindow: jest.Mock;
      unmarkPlatformWindow: jest.Mock;
      registerWindowRoot: jest.Mock;
      unregisterWindowRoot: jest.Mock;
    };
    // info 平台窗口
    const win = createFakeWindow();
    const binding = yuna.registerYunaPlatformWindow(
      asWindow(win),
      'host',
      'http://127.0.0.1:3000/index.html?hashRouter=main',
    );

    // info URL 追加 yunaWinId 且保留原 hashRouter
    const url = new URL(binding.url);
    expect(url.searchParams.get('yunaWinId')).toBe(binding.yunaWinId);
    expect(url.searchParams.get('hashRouter')).toBe('main');
    // info 注册表可反查窗口与宿主
    expect(yuna.getYunaWindowById(binding.yunaWinId)).toBe(asWindow(win));
    expect(yuna.resolveYunaWindowHostId(binding.yunaWinId)).toBe(binding.yunaWinId);
    expect(yuna.getYunaWindowSurfaceById(binding.yunaWinId)).toBeNull();
    // info 仅注册一次 closed 监听
    expect(win.once).toHaveBeenCalledTimes(1);
    expect(win.once).toHaveBeenCalledWith('closed', expect.any(Function));
    // info 窗口根以全局种子登记（线程列表按窗口解析）
    expect(roots.registerWindowRoot).toHaveBeenCalledTimes(1);
    expect(roots.registerWindowRoot).toHaveBeenCalledWith(binding.yunaWinId, null, null);
    // info 平台窗口标记用于排除业主查询
    expect(roots.markPlatformWindow).toHaveBeenCalledWith(binding.yunaWinId);
    // info 关闭时注销窗口根与平台标记
    win.emitClosed();
    expect(roots.unregisterWindowRoot).toHaveBeenCalledWith(binding.yunaWinId);
    expect(roots.unmarkPlatformWindow).toHaveBeenCalledWith(binding.yunaWinId);
  });

  it('持久化的安装目录根在启动恢复时被清空并登记为空工作区', () => {
    const snapshot = jest.requireMock(
      '../../../nodeServer/server/ideAsync/workspaceSnapshot',
    ) as {
      readWorkspaceSnapshotV2: jest.Mock;
      writeWorkspaceSnapshotV2: jest.Mock;
    };
    const roots = jest.requireMock(
      '../../../nodeServer/server/ideAsync/workspaceWindowRoots',
    ) as { registerWindowRoot: jest.Mock };
    const installDir = path.join(process.cwd(), '__fixtures_install__', 'yuna_prod');
    snapshot.readWorkspaceSnapshotV2.mockReturnValueOnce({
      root: installDir,
      recents: [installDir, path.join(process.cwd(), 'src')],
      refsByProject: {},
      untitledConfigPath: null,
      lastConfigPath: null,
      identity: `folder:${installDir}`,
    });
    const previous = process.env.YUNA_INSTALL_DIR;
    process.env.YUNA_INSTALL_DIR = installDir;
    try {
      const win = createFakeWindow();
      const binding = yuna.registerYunaPlatformWindow(
        asWindow(win),
        'host',
        'http://127.0.0.1:3000/index.html',
      );
      expect(roots.registerWindowRoot).toHaveBeenCalledWith(binding.yunaWinId, null, null);
      expect(snapshot.writeWorkspaceSnapshotV2).toHaveBeenCalledWith(
        expect.objectContaining({
          root: null,
          identity: null,
          untitledConfigPath: null,
          lastConfigPath: null,
          recents: [path.join(process.cwd(), 'src')],
        }),
      );
    } finally {
      if (previous === undefined) delete process.env.YUNA_INSTALL_DIR;
      else process.env.YUNA_INSTALL_DIR = previous;
    }
  });

  it('布局窗口继承调用方工作区种子（agent 与 editor 同源）', () => {
    // info 调用方当前工作区为已保存的组合工作区文件：种子必须原样继承
    const roots = jest.requireMock('../../../nodeServer/server/ideAsync/workspaceWindowRoots') as {
      readInheritedWorkspaceSeed: jest.Mock;
    };
    roots.readInheritedWorkspaceSeed.mockReturnValue({
      projectPath: 'D:/work/demo.yuna-workspace',
    });

    expect(yuna.resolveInheritedLayoutWindowParams('win-editor')).toEqual({
      projectPath: 'D:/work/demo.yuna-workspace',
    });
    expect(roots.readInheritedWorkspaceSeed).toHaveBeenCalledWith('win-editor');
  });

  it('调用方无工作区种子时布局窗口不写 projectPath', () => {
    // info 无种子由窗口工厂按 surface 处理：agent 回落全局，editor 保持空态
    const roots = jest.requireMock('../../../nodeServer/server/ideAsync/workspaceWindowRoots') as {
      readInheritedWorkspaceSeed: jest.Mock;
    };
    roots.readInheritedWorkspaceSeed.mockReturnValue(null);

    expect(yuna.resolveInheritedLayoutWindowParams('win-empty')).toBeUndefined();
  });

  it('同一窗口重复登记复用 id 与地址，不重复入表', () => {
    // info 同一平台窗口
    const win = createFakeWindow();
    const first = yuna.registerYunaPlatformWindow(
      asWindow(win),
      'terminal',
      'http://127.0.0.1:3000/index.html',
    );
    const second = yuna.registerYunaPlatformWindow(
      asWindow(win),
      'terminal',
      'http://127.0.0.1:3000/index.html',
    );

    // info 身份与地址稳定
    expect(second.yunaWinId).toBe(first.yunaWinId);
    expect(second.url).toBe(first.url);
    // info 事件只发一次（注册表只有一条）
    yuna.broadcastToYunaWindows('ide-chat:event', { type: 'delta' });
    expect(win.webContents.send).toHaveBeenCalledTimes(1);
  });

  it('广播只投递到已登记窗口，并支持按 id 过滤', () => {
    // info 两个平台窗口与一个未登记窗口
    const mainWin = createFakeWindow();
    const terminalWin = createFakeWindow();
    const outsider = createFakeWindow();
    const mainBinding = yuna.registerYunaPlatformWindow(
      asWindow(mainWin),
      'host',
      'http://127.0.0.1:3000/index.html',
    );
    const terminalBinding = yuna.registerYunaPlatformWindow(
      asWindow(terminalWin),
      'terminal',
      'http://127.0.0.1:3000/index.html',
    );

    // info 全量广播命中两个已登记窗口，未登记窗口收不到
    yuna.broadcastToYunaWindows('ide-chat:event', { type: 'done' });
    expect(mainWin.webContents.send).toHaveBeenCalledTimes(1);
    expect(terminalWin.webContents.send).toHaveBeenCalledTimes(1);
    expect(outsider.webContents.send).not.toHaveBeenCalled();

    // info 定向广播只命中指定窗口
    mainWin.webContents.send.mockClear();
    terminalWin.webContents.send.mockClear();
    yuna.broadcastToYunaWindows(
      'ide-chat:event',
      { type: 'delta' },
      { winIds: new Set([terminalBinding.yunaWinId]) },
    );
    expect(mainWin.webContents.send).not.toHaveBeenCalled();
    expect(terminalWin.webContents.send).toHaveBeenCalledTimes(1);
    expect(mainBinding.yunaWinId).not.toBe(terminalBinding.yunaWinId);
  });

  it('IDE 退出只关闭既有 IDE 窗口，不关闭平台窗口', () => {
    // info 平台窗口与 IDE 宿主窗口
    const platformWin = createFakeWindow();
    const ideHostWin = createFakeWindow();
    yuna.registerYunaPlatformWindow(
      asWindow(platformWin),
      'host',
      'http://127.0.0.1:3000/index.html',
    );
    yuna.registerYunaHostWindow(asWindow(ideHostWin));

    // info 关闭全部 yuna 窗口
    yuna.closeAllYunaWindows();
    expect(platformWin.close).not.toHaveBeenCalled();
    expect(ideHostWin.close).toHaveBeenCalledTimes(1);
  });

  it('窗口关闭后从注册表移除，后续广播不再投递', () => {
    // info 平台窗口
    const win = createFakeWindow();
    const binding = yuna.registerYunaPlatformWindow(
      asWindow(win),
      'terminal',
      'http://127.0.0.1:3000/index.html',
    );

    // info 触发窗口关闭
    win.emitClosed();
    expect(yuna.getYunaWindowById(binding.yunaWinId)).toBeNull();
    yuna.broadcastToYunaWindows('ide-chat:event', { type: 'delta' });
    expect(win.webContents.send).not.toHaveBeenCalled();
  });
});
