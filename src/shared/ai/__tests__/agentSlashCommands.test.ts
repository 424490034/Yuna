/**
 * 内置斜杠命令菜单单测（平台命令对非 Claude Code 会话可见）
 *
 * @jest-environment node
 */

import {
  getBuiltinSlashCommands,
  YUNA_BUILTIN_SLASH_COMMANDS,
} from '../agentSlashCommands';

/** 平台内置命令的菜单形式（与实现导出的清单同口径，避免新增命令后计数过期） */
const platformMenuCommands = YUNA_BUILTIN_SLASH_COMMANDS.map(
  (item) => `/${item.name}`,
);

describe('getBuiltinSlashCommands', () => {
  it('非 Claude Code 会话返回平台内置命令', () => {
    const commands = getBuiltinSlashCommands(undefined);
    expect(commands.map((item) => item.command)).toEqual(
      expect.arrayContaining([
        '/compact',
        '/context',
        '/export',
        '/share',
        '/speak',
        '/transcribe',
        '/debugbundle',
        '/pause',
        '/resume',
        '/rewind',
        '/dirs',
      ]),
    );
  });

  it('团队/未知 Agent 类型也返回平台内置命令', () => {
    expect(getBuiltinSlashCommands('team').map((item) => item.command)).toEqual(
      platformMenuCommands,
    );
    expect(
      getBuiltinSlashCommands('unknown-agent').map((item) => item.command),
    ).toEqual(platformMenuCommands);
  });

  it('Claude Code 会话保持自身命令集', () => {
    const commands = getBuiltinSlashCommands('claude-code');
    expect(commands.map((item) => item.command)).toEqual([
      '/clear',
      '/compact',
      '/context',
      '/usage',
    ]);
  });
});
