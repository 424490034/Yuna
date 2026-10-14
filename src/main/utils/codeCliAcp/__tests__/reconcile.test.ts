// info planReconcile 测试：最小幂等操作集 / 模式归一化 / 上限截断

import { planReconcile } from '../reconcile';

describe('planReconcile', () => {
  // info 无差异返回空数组
  it('desired 与 observed 一致时返回空操作集', () => {
    const ops = planReconcile(
      { model: 'm1', mode: 'code' },
      { model: 'm1', mode: 'code' },
    );
    expect(ops).toEqual([]);
  });

  // info 仅模型差异
  it('仅模型差异生成 setModel', () => {
    const ops = planReconcile({ model: 'm2', mode: 'code' }, { model: 'm1', mode: 'code' });
    expect(ops).toEqual([{ kind: 'setModel', value: 'm2' }]);
  });

  // info 仅模式差异
  it('仅模式差异生成 setMode', () => {
    const ops = planReconcile({ model: 'm1', mode: 'architect' }, { model: 'm1', mode: 'code' });
    expect(ops).toEqual([{ kind: 'setMode', value: 'architect' }]);
  });

  // info 模式归一化：大小写不敏感 + availableModes 前缀匹配
  it('模式别名归一化后无差异', () => {
    const ops = planReconcile(
      { model: 'm1', mode: 'ARCHITECT' },
      { model: 'm1', mode: 'architect' },
      ['architect', 'code'],
    );
    expect(ops).toEqual([]);
  });

  // info desired 模式经归一化映射到 availableModes 中的规范值
  it('模式归一化映射到规范值', () => {
    const ops = planReconcile(
      { model: 'm1', mode: 'Plan' },
      { model: 'm1', mode: 'code' },
      ['plan', 'code'],
    );
    expect(ops).toEqual([{ kind: 'setMode', value: 'plan' }]);
  });

  // info desired null 表示用户未指定，不生成操作
  it('desired null 不生成操作', () => {
    const ops = planReconcile({ model: null, mode: null }, { model: 'm1', mode: 'code' });
    expect(ops).toEqual([]);
  });

  // info 超过上限截断（默认 8）
  it('操作数超过上限时截断', () => {
    // info 构造多轮差异场景：模型+模式 = 2 项（本函数仅两类），用 maxActions=1 验证截断
    const ops = planReconcile(
      { model: 'm2', mode: 'architect' },
      { model: 'm1', mode: 'code' },
      undefined,
      1,
    );
    expect(ops.length).toBe(1);
    // info 截断保留首个操作（顺序约定：模式优先）
    expect(ops[0]?.kind).toBe('setMode');
  });

  // info 双差异默认顺序：先模式后模型（模式影响回合行为，优先处理）
  it('双差异时先生成 setMode 再 setModel', () => {
    const ops = planReconcile(
      { model: 'm2', mode: 'architect' },
      { model: 'm1', mode: 'code' },
    );
    expect(ops.map((o) => o.kind)).toEqual(['setMode', 'setModel']);
  });
});
