/**
 * @jest-environment node
 */
// info MCP 会话工具视图作用域核心测试
// info 覆盖主会话、子代理派生、嵌套派生与线程隔离的视图键规则

import {
  resolveMcpSessionViewKey,
  resolveMcpSessionViewScope,
} from '../mcpSessionToolViewTypes';

describe('resolveMcpSessionViewScope 视图键与派生来源', () => {
  // info 主会话只有自身视图，不继承其他会话
  it('主会话只返回自身视图键', () => {
    const scope = resolveMcpSessionViewScope({ threadId: 't1' });
    expect(scope.viewKey).toBe(resolveMcpSessionViewKey({ threadId: 't1' }));
    expect(scope.seedKey).toBeUndefined();
  });

  // info 子代理首次开启时从主会话继承已授予工具
  it('子代理从主会话派生', () => {
    const scope = resolveMcpSessionViewScope({
      threadId: 't1',
      agentId: 'a1',
    });
    expect(scope.viewKey).toBe('t1|a1');
    expect(scope.seedKey).toBe('t1|main');
  });

  // info 嵌套子代理从直接派生者继承，而不是绕过父级回到主会话
  it('嵌套子代理从直接派生者继承', () => {
    const scope = resolveMcpSessionViewScope({
      threadId: 't1',
      agentId: 'a2',
      parentAgentId: 'a1',
    });
    expect(scope.viewKey).toBe('t1|a2');
    expect(scope.seedKey).toBe('t1|a1');
  });

  // info 主会话、子代理、兄弟子代理互不共用视图键
  it('同线程内主会话与子代理视图键互不相同', () => {
    const keys = new Set([
      resolveMcpSessionViewScope({ threadId: 't1' }).viewKey,
      resolveMcpSessionViewScope({ threadId: 't1', agentId: 'a1' }).viewKey,
      resolveMcpSessionViewScope({ threadId: 't1', agentId: 'a2' }).viewKey,
    ]);
    expect(keys.size).toBe(3);
  });

  // info 不同线程即使子代理 id 相同也保持隔离
  it('跨线程视图键隔离', () => {
    const left = resolveMcpSessionViewScope({ threadId: 't1', agentId: 'a1' });
    const right = resolveMcpSessionViewScope({ threadId: 't2', agentId: 'a1' });
    expect(left.viewKey).not.toBe(right.viewKey);
    expect(left.seedKey).not.toBe(right.seedKey);
  });
});
