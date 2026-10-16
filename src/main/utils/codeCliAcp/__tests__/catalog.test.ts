// info catalog 测试：能力事件投影 / 非能力事件返回 null / 会话初始化投影 / 合并

import { projectUpdateToHandshake, snapshotFromSessionInit, mergeHandshake } from '../catalog';
import type { NormalizedAcpUpdate } from '../../../../shared/types/codeCliAcp';

describe('projectUpdateToHandshake', () => {
  it('available_commands_update 投影为 availableCommands', () => {
    const update = { kind: 'available_commands_update', commands: [{ name: 'x' }] } as unknown as NormalizedAcpUpdate;
    expect(projectUpdateToHandshake(update)).toEqual({ availableCommands: [{ name: 'x' }] });
  });

  it('config_options_sync 投影为 configOptions', () => {
    const update = { kind: 'config_options_sync', options: [{ id: 'thought' }] } as unknown as NormalizedAcpUpdate;
    expect(projectUpdateToHandshake(update)).toEqual({ configOptions: [{ id: 'thought' }] });
  });

  it('非能力事件返回 null', () => {
    const update = { kind: 'message_delta', text: 'hi' } as unknown as NormalizedAcpUpdate;
    expect(projectUpdateToHandshake(update)).toBeNull();
  });
});

describe('snapshotFromSessionInit', () => {
  it('投影模式/模型/配置', () => {
    expect(
      snapshotFromSessionInit({ modes: { current: 'x' }, models: [{ id: 'm' }], configOptions: [{ id: 'c' }] }),
    ).toEqual({ availableModes: { current: 'x' }, availableModels: [{ id: 'm' }], configOptions: [{ id: 'c' }] });
  });

  it('缺省字段不入快照', () => {
    expect(snapshotFromSessionInit({ modes: { a: 1 } })).toEqual({ availableModes: { a: 1 } });
    expect(snapshotFromSessionInit({})).toEqual({});
  });
});

describe('mergeHandshake', () => {
  it('同名字段覆盖；configOptions 按 id 合并（既有覆盖 + 新项追加）', () => {
    const base = { availableModes: { a: 1 }, configOptions: [{ id: 'keep' }, { id: 'update', value: 'old' }] };
    const merged = mergeHandshake(base, {
      configOptions: [{ id: 'update', value: 'new' }, { id: 'added' }],
    });
    expect(merged.availableModes).toEqual({ a: 1 });
    expect(merged.configOptions).toEqual([{ id: 'keep' }, { id: 'update', value: 'new' }, { id: 'added' }]);
  });

  it('仅一侧有 configOptions 时直接取该侧', () => {
    expect(mergeHandshake({}, { configOptions: [{ id: 'x' }] }).configOptions).toEqual([{ id: 'x' }]);
    expect(mergeHandshake({ configOptions: [{ id: 'x' }] }, {}).configOptions).toEqual([{ id: 'x' }]);
  });

  it('非数组 configOptions 回退取 incoming', () => {
    expect(mergeHandshake({ configOptions: 'oops' as never }, { configOptions: [{ id: 'x' }] }).configOptions).toEqual([
      { id: 'x' },
    ]);
  });
});
