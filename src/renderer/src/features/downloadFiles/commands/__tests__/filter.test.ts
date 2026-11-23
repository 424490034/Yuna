import {
  EMPTY_DOWNLOAD_COMMAND_CONTEXT,
  type DownloadCommandContext,
} from '../../../../../../shared/download/commands';
import { filterDownloadCommands } from '../filter';

/** 构造启用上下文 */
const createContext = (
  overrides: Partial<DownloadCommandContext> = {},
): DownloadCommandContext => ({
  ...EMPTY_DOWNLOAD_COMMAND_CONTEXT,
  navKey: 'downloads',
  ...overrides,
});

describe('命令面板过滤', () => {
  it('按名称与标识搜索', () => {
    expect(
      filterDownloadCommands('pause', createContext()).map(
        (item) => item.command.id,
      ),
    ).toContain('task.pause');
    expect(
      filterDownloadCommands('task.remove-files', createContext()).map(
        (item) => item.command.id,
      ),
    ).toEqual(['task.remove-files']);
  });

  it('返回启用状态', () => {
    const disabled = filterDownloadCommands('pause', createContext());
    expect(disabled[0].enabled).toBe(false);
    const enabled = filterDownloadCommands(
      'pause',
      createContext({ hasTask: true, canPause: true }),
    );
    expect(enabled[0].enabled).toBe(true);
  });

  it('无匹配时返回空列表', () => {
    expect(filterDownloadCommands('not-a-command', createContext())).toEqual(
      [],
    );
  });
});
