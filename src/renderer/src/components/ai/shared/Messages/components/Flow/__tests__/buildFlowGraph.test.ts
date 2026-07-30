// info buildFlowGraph 测试 — 消息流图构建（新数据模型）
// info 验证 FlowGraphData: nodeIds / edges(source,target,state) / activePath / stats

import { buildFlowGraph } from '../buildFlowGraph';
import type { YuanUIMessage } from '../../../../types/message';

/** 构建测试用消息 */
function makeMessage(overrides: Partial<YuanUIMessage> & { id: string }): YuanUIMessage {
  return {
    role: 'user',
    content: '测试消息',
    parts: [],
    metadata: {},
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

describe('buildFlowGraph', () => {
  it('空消息列表返回空图', () => {
    // info 无消息时 nodeIds/edges 为空，activePath 为空集合
    const result = buildFlowGraph([]);
    expect(result.nodeIds).toHaveLength(0);
    expect(result.edges).toHaveLength(0);
    expect(result.activePath.size).toBe(0);
  });

  it('单条消息创建一个节点', () => {
    // info 单条消息纳入 nodeIds，无 parent 因而无边
    const msg = makeMessage({ id: 'msg-1' });
    const result = buildFlowGraph([msg]);
    expect(result.nodeIds).toHaveLength(1);
    expect(result.nodeIds[0]).toBe('msg-1');
    expect(result.edges).toHaveLength(0);
  });

  it('两条连续消息建立 parent→child 边', () => {
    // info parentId 存在时生成 source/target 边
    const msg1 = makeMessage({ id: 'msg-1' });
    const msg2 = makeMessage({ id: 'msg-2', metadata: { parentId: 'msg-1' } });
    const result = buildFlowGraph([msg1, msg2]);
    expect(result.nodeIds).toHaveLength(2);
    expect(result.edges).toHaveLength(1);
    expect(result.edges[0]).toEqual({
      source: 'msg-1',
      target: 'msg-2',
      state: 'active',
    });
  });

  it('边字段使用 source/target/state 而非旧字段', () => {
    // info 确保不出现旧的 sourceId/targetId/type 字段名
    const msg1 = makeMessage({ id: 'msg-1' });
    const msg2 = makeMessage({ id: 'msg-2', metadata: { parentId: 'msg-1' } });
    const result = buildFlowGraph([msg1, msg2]);
    const edge = result.edges[0];
    expect(edge).toHaveProperty('source');
    expect(edge).toHaveProperty('target');
    expect(edge).toHaveProperty('state');
    expect(edge).not.toHaveProperty('sourceId');
    expect(edge).not.toHaveProperty('targetId');
    expect(edge).not.toHaveProperty('type');
  });

  it('activePath 包含最后一条消息（回溯到根）', () => {
    // info 最后一条非 system 消息回溯到根，整条链路在 activePath 中
    const msg1 = makeMessage({ id: 'msg-1' });
    const msg2 = makeMessage({ id: 'msg-2', metadata: { parentId: 'msg-1' } });
    const msg3 = makeMessage({ id: 'msg-3', metadata: { parentId: 'msg-2' } });
    const result = buildFlowGraph([msg1, msg2, msg3]);
    expect(result.activePath.has('msg-3')).toBe(true);
    expect(result.activePath.has('msg-2')).toBe(true);
    expect(result.activePath.has('msg-1')).toBe(true);
    expect(result.activePath.size).toBe(3);
  });

  it('activePath 跳过末尾的 system 消息', () => {
    // info 最后一条非 system 消息才是 activePath 起点
    const msg1 = makeMessage({ id: 'msg-1' });
    const msg2 = makeMessage({ id: 'msg-2', metadata: { parentId: 'msg-1' } });
    const msg3 = makeMessage({ id: 'msg-3', role: 'system', metadata: { parentId: 'msg-2' } });
    const result = buildFlowGraph([msg1, msg2, msg3]);
    // info msg-2 是最后一条非 system 消息
    expect(result.activePath.has('msg-2')).toBe(true);
    expect(result.activePath.has('msg-1')).toBe(true);
    // info system 消息不在 activePath 中
    expect(result.activePath.has('msg-3')).toBe(false);
  });

  it('主链边状态为 active', () => {
    // info parent 和 child 都在 activePath 上时，边状态为 active
    const msg1 = makeMessage({ id: 'msg-1' });
    const msg2 = makeMessage({ id: 'msg-2', metadata: { parentId: 'msg-1' } });
    const result = buildFlowGraph([msg1, msg2]);
    expect(result.edges[0].state).toBe('active');
  });

  it('分支场景产生 sibling 与 inactive 边', () => {
    // info 同一 parent 有多个 child 时，非 activePath 的 child 边为 sibling/inactive
    const msg1 = makeMessage({ id: 'msg-1' });
    // info 两个分支，msg-2 在前（会成为 activePath），msg-3 在后但也是 parentId=msg-1
    const msg2 = makeMessage({ id: 'msg-2', metadata: { parentId: 'msg-1' } });
    const msg3 = makeMessage({ id: 'msg-3', metadata: { parentId: 'msg-1' } });
    // info msg-3 是最后一条消息，activePath = {msg-3, msg-1}
    const result = buildFlowGraph([msg1, msg2, msg3]);

    expect(result.activePath.has('msg-3')).toBe(true);
    expect(result.activePath.has('msg-1')).toBe(true);
    expect(result.activePath.has('msg-2')).toBe(false);

    // info 找到 msg-1→msg-2 的边（parent active, child inactive → sibling）
    const edgeToMsg2 = result.edges.find((e) => e.target === 'msg-2');
    expect(edgeToMsg2).toBeDefined();
    expect(edgeToMsg2!.state).toBe('sibling');

    // info 找到 msg-1→msg-3 的边（parent active, child active → active）
    const edgeToMsg3 = result.edges.find((e) => e.target === 'msg-3');
    expect(edgeToMsg3).toBeDefined();
    expect(edgeToMsg3!.state).toBe('active');
  });

  it('非活跃子树边状态为 inactive', () => {
    // info parent 不在 activePath 时，其子边为 inactive
    const msg1 = makeMessage({ id: 'msg-1' });
    const msg2 = makeMessage({ id: 'msg-2', metadata: { parentId: 'msg-1' } });
    // info msg-3 挂在 msg-2 下，但 activePath 终点是 msg-4（另一条分支）
    const msg3 = makeMessage({ id: 'msg-3', metadata: { parentId: 'msg-2' } });
    const msg4 = makeMessage({ id: 'msg-4', metadata: { parentId: 'msg-1' } });
    const result = buildFlowGraph([msg1, msg2, msg3, msg4]);

    // info activePath = {msg-4, msg-1}
    expect(result.activePath.has('msg-4')).toBe(true);

    // info msg-2→msg-3 边：parent(msg-2) 不在 activePath → inactive
    const edgeToMsg3 = result.edges.find((e) => e.target === 'msg-3');
    expect(edgeToMsg3).toBeDefined();
    expect(edgeToMsg3!.state).toBe('inactive');
  });

  it('stats 统计信息正确', () => {
    // info nodeCount 等于消息数；branchCount 为多出的分支数
    const msg1 = makeMessage({ id: 'msg-1' });
    const msg2 = makeMessage({ id: 'msg-2', metadata: { parentId: 'msg-1' } });
    const msg3 = makeMessage({ id: 'msg-3', metadata: { parentId: 'msg-1' } });
    const result = buildFlowGraph([msg1, msg2, msg3]);
    expect(result.stats.nodeCount).toBe(3);
    // info msg-1 有 2 个 child，多出 1 个分支
    expect(result.stats.branchCount).toBe(1);
    // info activePath 长度 = 2（msg-3 + msg-1）
    expect(result.stats.activePathLength).toBe(2);
  });

  it('超过 200 条消息时只取最后 200 条', () => {
    // info buildFlowGraph 内部 slice(-200)
    const msgs = Array.from({ length: 210 }, (_, i) =>
      makeMessage({ id: `msg-${i}`, content: `消息 ${i}` }),
    );
    const result = buildFlowGraph(msgs);
    expect(result.nodeIds).toHaveLength(200);
    expect(result.stats.nodeCount).toBe(200);
    // info 应包含 msg-10 到 msg-209
    expect(result.nodeIds[0]).toBe('msg-10');
    expect(result.nodeIds[199]).toBe('msg-209');
  });

  it('parent 不在消息列表内时不生成边', () => {
    // info parentId 指向不存在的消息，忽略该 parent 关系
    const msg = makeMessage({ id: 'msg-1', metadata: { parentId: 'ghost' } });
    const result = buildFlowGraph([msg]);
    expect(result.nodeIds).toHaveLength(1);
    expect(result.edges).toHaveLength(0);
  });
});
