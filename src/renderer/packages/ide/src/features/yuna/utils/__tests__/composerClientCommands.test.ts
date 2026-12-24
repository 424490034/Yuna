// info 客户端动作命令测试：与已占用命令去重、动作解析与设置页落点
import {
  COMPOSER_CLIENT_COMMANDS,
  clientCommandsToSlashMenuEntries,
  resolveClientCommandAction,
} from '../../../../../../agent-chat/src/utils/composerClientCommands';

describe('COMPOSER_CLIENT_COMMANDS', () => {
  it('覆盖设置导航与计划模式切换', () => {
    expect(COMPOSER_CLIENT_COMMANDS.map((command) => command.name)).toEqual([
      'settings',
      'mcp',
      'models',
      'model',
      'switch',
      'usage',
      'skills',
      'agents',
      'plugins',
      'marketplace',
      'tools',
      'knowledge',
      'diagnostics',
      'jobs',
      'plan',
    ]);
  });
});

describe('clientCommandsToSlashMenuEntries', () => {
  it('已占用名称跳过，未占用补位', () => {
    const entries = clientCommandsToSlashMenuEntries(new Set(['settings', 'plan']));
    expect(entries.map((entry) => entry.name)).toEqual([
      'mcp',
      'models',
      'model',
      'switch',
      'usage',
      'skills',
      'agents',
      'plugins',
      'marketplace',
      'tools',
      'knowledge',
      'diagnostics',
      'jobs',
    ]);
    expect(entries.every((entry) => entry.insert.type === 'action')).toBe(true);
  });

  it('全部占用时返回空数组', () => {
    const taken = new Set(COMPOSER_CLIENT_COMMANDS.map((command) => command.name));
    expect(clientCommandsToSlashMenuEntries(taken)).toEqual([]);
  });

  it('设置类命令携带合法导航 id', () => {
    const entries = clientCommandsToSlashMenuEntries(new Set());
    const mcp = entries.find((entry) => entry.name === 'mcp');
    expect(mcp?.insert).toEqual({
      type: 'action',
      action: { kind: 'open-settings', nav: 'tools' },
    });
  });
});

describe('resolveClientCommandAction', () => {
  it('支持带前导斜杠与大小写', () => {
    expect(resolveClientCommandAction('/Settings')).toEqual({
      kind: 'open-settings',
      nav: 'general',
    });
    expect(resolveClientCommandAction('plan')).toEqual({ kind: 'toggle-plan-mode' });
    expect(resolveClientCommandAction('/model')).toEqual({ kind: 'open-model-picker' });
    expect(resolveClientCommandAction('switch')).toEqual({ kind: 'open-model-picker' });
  });

  it('非客户端命令返回 null', () => {
    expect(resolveClientCommandAction('/compact')).toBeNull();
  });
});

