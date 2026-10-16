// info acpSlashMapping 测试：command/name 兼容、HTTP/SDK 两形状提示与补全行为、无名跳过、来源固定 acp

import { mapAcpCommandToSlashCommand, mapAcpCommandsToSlashCommands } from '../acpSlashMapping';

describe('mapAcpCommandsToSlashCommands', () => {
  it('HTTP 形状：command 优先，携带 hint/completionBehavior', () => {
    const out = mapAcpCommandsToSlashCommands([
      { command: 'review', description: 'review code', hint: 'file', completion_behavior: 'neutral_tip_on_empty' },
    ]);
    expect(out).toEqual([
      {
        name: 'review',
        description: 'review code',
        kind: 'template',
        source: 'acp',
        selectionBehavior: 'insert',
        hint: 'file',
        completionBehavior: 'neutral_tip_on_empty',
      },
    ]);
  });

  it('SDK 形状：从 name/input.hint/_meta 提取', () => {
    const mapped = mapAcpCommandToSlashCommand({
      name: 'compact',
      input: { hint: 'ctx' },
      _meta: { completion_behavior: 'normal', empty_turn_tip_code: 'tip', empty_turn_tip_params: { a: 1 } },
    });
    expect(mapped).toEqual({
      name: 'compact',
      description: undefined,
      kind: 'template',
      source: 'acp',
      selectionBehavior: 'insert',
      hint: 'ctx',
      completionBehavior: 'normal',
      emptyTurnTipCode: 'tip',
      emptyTurnTipParams: { a: 1 },
    });
  });

  it('跳过无名项', () => {
    const out = mapAcpCommandsToSlashCommands([{ command: 'a' }, { description: 'no name' }, { command: '  ' }]);
    expect(out.map((c) => c.name)).toEqual(['a']);
  });

  it('空列表返回空', () => {
    expect(mapAcpCommandsToSlashCommands([])).toEqual([]);
  });
});
