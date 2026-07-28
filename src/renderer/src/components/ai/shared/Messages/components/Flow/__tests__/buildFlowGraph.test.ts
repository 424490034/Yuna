// info buildFlowGraph 测试 — 消息流图构建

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
    const result = buildFlowGraph([]);
    expect(result.nodes).toHaveLength(0);
    expect(result.edges).toHaveLength(0);
  });

  it('单条消息创建一个节点', () => {
    const msg = makeMessage({ id: 'msg-1' });
    const result = buildFlowGraph([msg]);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].id).toBe('msg-1');
    expect(result.nodes[0].type).toBe('message');
  });

  it('两条连续消息建立 parent 关系', () => {
    const msg1 = makeMessage({ id: 'msg-1' });
    const msg2 = makeMessage({ id: 'msg-2', metadata: { parentId: 'msg-1' } });
    const result = buildFlowGraph([msg1, msg2]);
    expect(result.nodes).toHaveLength(2);
    expect(result.edges).toHaveLength(1);
    expect(result.edges[0]).toEqual({
      sourceId: 'msg-1',
      targetId: 'msg-2',
      type: 'parent',
    });
  });

  it('深度计算正确', () => {
    const msg1 = makeMessage({ id: 'msg-1' });
    const msg2 = makeMessage({ id: 'msg-2', metadata: { parentId: 'msg-1' } });
    const msg3 = makeMessage({ id: 'msg-3', metadata: { parentId: 'msg-2' } });
    const result = buildFlowGraph([msg1, msg2, msg3]);
    const node1 = result.nodes.find((n) => n.id === 'msg-1')!;
    const node2 = result.nodes.find((n) => n.id === 'msg-2')!;
    const node3 = result.nodes.find((n) => n.id === 'msg-3')!;
    expect(node1.depth).toBe(0);
    expect(node2.depth).toBe(1);
    expect(node3.depth).toBe(2);
  });

  it('tool-call part 创建工具调用节点', () => {
    const msg = makeMessage({
      id: 'msg-1',
      role: 'assistant',
      parts: [
        { id: 'tc-1', type: 'tool-call' as const, toolCallId: 'call-1', toolName: 'search', args: {}, timestamp: Date.now() },
      ],
    });
    const result = buildFlowGraph([msg]);
    // info 1 个消息节点 + 1 个工具调用节点
    expect(result.nodes).toHaveLength(2);
    const toolNode = result.nodes.find((n) => n.type === 'tool-call');
    expect(toolNode).toBeDefined();
    expect(toolNode!.label).toBe('search');
    expect(result.edges).toHaveLength(1);
    expect(result.edges[0].type).toBe('tool-call');
  });

  it('tool-call + tool-result 建立连接', () => {
    const msg = makeMessage({
      id: 'msg-1',
      role: 'assistant',
      parts: [
        { id: 'tc-1', type: 'tool-call' as const, toolCallId: 'call-1', toolName: 'search', args: {}, timestamp: Date.now() },
        { id: 'tr-1', type: 'tool-result' as const, toolCallId: 'call-1', toolName: 'search', result: '结果数据', timestamp: Date.now() },
      ],
    });
    const result = buildFlowGraph([msg]);
    // info 1 消息节点 + 1 工具调用节点 + 1 工具结果节点
    expect(result.nodes).toHaveLength(3);
    const toolCallNode = result.nodes.find((n) => n.type === 'tool-call');
    const toolResultNode = result.nodes.find((n) => n.type === 'tool-result');
    expect(toolCallNode).toBeDefined();
    expect(toolResultNode).toBeDefined();
    // info 边: msg→tool-call + tool-call→tool-result
    expect(result.edges).toHaveLength(2);
    expect(result.edges[1].sourceId).toBe(toolCallNode!.id);
    expect(result.edges[1].targetId).toBe(toolResultNode!.id);
  });

  it('用户消息标记为 success 状态', () => {
    const msg = makeMessage({ id: 'msg-1', role: 'user' });
    const result = buildFlowGraph([msg]);
    expect(result.nodes[0].status).toBe('success');
  });

  it('错误状态消息标记为 error', () => {
    const msg = makeMessage({ id: 'msg-1', role: 'assistant', metadata: { status: 'error' } });
    const result = buildFlowGraph([msg]);
    expect(result.nodes[0].status).toBe('error');
  });
});