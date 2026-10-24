/**
 * 内置斜杠命令菜单单测（平台命令对非 Claude Code 会话可见）
 *
 * @jest-environment node
 */

import { getBuiltinSlashCommands } from '../agentSlashCommands';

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
      ]),
    );
  });

  it('团队/未知 Agent 类型也返回平台内置命令', () => {
    expect(getBuiltinSlashCommands('team').length).toBe(11);
    expect(getBuiltinSlashCommands('unknown-agent').length).toBe(11);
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
