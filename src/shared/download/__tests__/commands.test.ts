import {
  EMPTY_DOWNLOAD_COMMAND_CONTEXT,
  getCommandsByGroup,
  getDownloadCommand,
  isDownloadCommandEnabled,
  type DownloadCommandContext,
} from '../commands';

/** 构造启用上下文 */
const createContext = (
  overrides: Partial<DownloadCommandContext> = {},
): DownloadCommandContext => ({
  ...EMPTY_DOWNLOAD_COMMAND_CONTEXT,
  navKey: 'downloads',
  ...overrides,
});

describe('下载中心命令目录', () => {
  it('命令标识唯一且菜单分组稳定', () => {
    const ids = ['app.new-task', 'app.downloads', 'task.pause', 'task.remove'];
    ids.forEach((id) => expect(getDownloadCommand(id)).toBeDefined());
    expect(getCommandsByGroup('file')[0].id).toBe('app.new-task');
    expect(
      getCommandsByGroup('task').some((command) => command.id === 'task.pause'),
    ).toBe(true);
  });

  it('任务命令按上下文启用', () => {
    const pause = getDownloadCommand('task.pause');
    if (!pause) {
      throw new Error('missing command');
    }
    expect(isDownloadCommandEnabled(pause, createContext())).toBe(false);
    expect(
      isDownloadCommandEnabled(
        pause,
        createContext({ hasTask: true, canPause: true }),
      ),
    ).toBe(true);
    expect(
      isDownloadCommandEnabled(
        pause,
        createContext({ navKey: 'settings', hasTask: true, canPause: true }),
      ),
    ).toBe(false);
  });

  it('全选与检查器依赖下载页上下文', () => {
    const inspector = getDownloadCommand('app.toggle-inspector');
    const selectAll = getDownloadCommand('app.select-all');
    if (!inspector || !selectAll) {
      throw new Error('missing command');
    }
    expect(isDownloadCommandEnabled(inspector, createContext())).toBe(true);
    expect(
      isDownloadCommandEnabled(inspector, createContext({ navKey: 'plugins' })),
    ).toBe(false);
    expect(isDownloadCommandEnabled(selectAll, createContext())).toBe(false);
    expect(
      isDownloadCommandEnabled(selectAll, createContext({ visibleCount: 3 })),
    ).toBe(true);
  });
});
