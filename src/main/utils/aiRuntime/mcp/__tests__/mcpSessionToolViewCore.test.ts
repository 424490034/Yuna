/**
 * @jest-environment node
 */
// info mcpSessionToolViewCore 单元测试
// info 覆盖：两会话隔离、子代理懒加载不漂移、服务器增删刷新、缓存前缀稳定

import { computeStablePrefix } from '../../ide/chat/contextEntries/stablePrefix';
import { createMcpSessionToolViewStore } from '../mcpSessionToolViewCore';
import type {
  McpServerToolCatalogEntry,
  McpVisibleToolRef,
} from '../mcpSessionToolViewTypes';

const MAIN = 'thread-1|main';
const SUB = 'thread-1|sub';
const PEER = 'thread-2|main';

// info 构造目录：键为服务器名，值为工具名列表
function makeCatalog(servers: Record<string, string[]>): McpServerToolCatalogEntry[] {
  return Object.entries(servers).map(([serverName, toolNames]) => ({ serverName, toolNames }));
}

// info 可见工具转为稳定字符串，便于断言与排序比较
function toNames(refs: readonly McpVisibleToolRef[]): string[] {
  return refs.map((ref) => `${ref.serverName}:${ref.toolName}`);
}

// info 用可见工具构造稳定前缀，验证缓存前缀稳定
function fingerprint(refs: readonly McpVisibleToolRef[]): string {
  return computeStablePrefix({
    system: '系统提示',
    tools: toNames(refs).map((name) => ({ name, description: '', inputSchema: {} })),
  }).fingerprint;
}

describe('会话级工具视图', () => {
  it('两会话隔离：调用增量只授予完成调用的会话', () => {
    const store = createMcpSessionToolViewStore();
    store.openSession({ sessionId: MAIN });
    store.openSession({ sessionId: PEER });
    store.syncCatalog(makeCatalog({ alpha: ['load'] }));

    const before = fingerprint(store.getVisibleTools(MAIN));
    // info 调用窗口内新增工具只挂作用域，窗口结束前两个会话都不可见
    store.beginCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load'] });
    store.syncCatalog(makeCatalog({ alpha: ['load', 'loaded'] }));
    expect(toNames(store.getVisibleTools(MAIN))).toEqual(['alpha:load']);
    expect(toNames(store.getVisibleTools(PEER))).toEqual(['alpha:load']);

    const record = store.endCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load', 'loaded'] });
    expect(record?.source).toBe('session-call');
    expect(record?.added).toEqual(['loaded']);
    expect(toNames(store.getVisibleTools(MAIN))).toEqual(['alpha:load', 'alpha:loaded']);
    expect(toNames(store.getVisibleTools(PEER))).toEqual(['alpha:load']);
    // info 主会话前缀指纹不因其他会话的调用增量而变化
    expect(fingerprint(store.getVisibleTools(PEER))).toBe(before);

    // info 对端自己调用一次该服务器后也获得该工具
    store.beginCall({ sessionId: PEER, serverName: 'alpha', toolNames: ['load', 'loaded'] });
    store.endCall({ sessionId: PEER, serverName: 'alpha', toolNames: ['load', 'loaded'] });
    expect(toNames(store.getVisibleTools(PEER))).toEqual(['alpha:load', 'alpha:loaded']);
  });

  it('子代理懒加载不改变主会话工具清单与缓存前缀', () => {
    const store = createMcpSessionToolViewStore();
    store.openSession({ sessionId: MAIN });
    store.syncCatalog(makeCatalog({ alpha: ['load'] }));
    const mainBefore = fingerprint(store.getVisibleTools(MAIN));

    // info 子代理继承主会话视图，随后调用懒加载工具
    store.openSession({ sessionId: SUB, seedSessionId: MAIN });
    store.beginCall({ sessionId: SUB, serverName: 'alpha', toolNames: ['load'] });
    store.syncCatalog(makeCatalog({ alpha: ['load', 'loaded'] }));
    store.endCall({ sessionId: SUB, serverName: 'alpha', toolNames: ['load', 'loaded'] });

    expect(toNames(store.getVisibleTools(SUB))).toEqual(['alpha:load', 'alpha:loaded']);
    expect(toNames(store.getVisibleTools(MAIN))).toEqual(['alpha:load']);
    expect(fingerprint(store.getVisibleTools(MAIN))).toBe(mainBefore);
  });

  it('新视图继承派生会话已授予的工具，恢复会话保留自身视图', () => {
    const store = createMcpSessionToolViewStore();
    store.openSession({ sessionId: MAIN });
    store.syncCatalog(makeCatalog({ alpha: ['load'] }));
    store.beginCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load'] });
    store.syncCatalog(makeCatalog({ alpha: ['load', 'loaded'] }));
    store.endCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load', 'loaded'] });

    // info 派生视图继承主会话已授予的懒加载工具
    store.openSession({ sessionId: SUB, seedSessionId: MAIN });
    expect(toNames(store.getVisibleTools(SUB))).toContain('alpha:loaded');
    // info 无派生来源的新会话看不到作用域增量
    store.openSession({ sessionId: PEER });
    expect(toNames(store.getVisibleTools(PEER))).not.toContain('alpha:loaded');
    // info 恢复会话：再次开启忽略新的派生来源，保留自身视图
    store.openSession({ sessionId: MAIN, seedSessionId: PEER });
    expect(toNames(store.getVisibleTools(MAIN))).toContain('alpha:loaded');
  });

  it('服务器新增按策略刷新全部会话并记录来源', () => {
    const store = createMcpSessionToolViewStore();
    store.openSession({ sessionId: MAIN });
    store.openSession({ sessionId: PEER });
    store.syncCatalog(makeCatalog({ alpha: ['load'] }));

    const changes = store.syncCatalog(makeCatalog({ alpha: ['load'], beta: ['search'] }));
    expect(changes.some((item) => item.source === 'server-added' && item.serverName === 'beta')).toBe(true);
    expect(toNames(store.getVisibleTools(MAIN))).toEqual(['alpha:load', 'beta:search']);
    expect(toNames(store.getVisibleTools(PEER))).toEqual(['alpha:load', 'beta:search']);
  });

  it('服务器移除按策略刷新全部会话并记录来源', () => {
    const store = createMcpSessionToolViewStore();
    store.openSession({ sessionId: MAIN });
    store.openSession({ sessionId: PEER });
    store.syncCatalog(makeCatalog({ alpha: ['load'], beta: ['search'] }));

    const changes = store.syncCatalog(makeCatalog({ alpha: ['load'] }));
    const removedRecord = changes.find((item) => item.source === 'server-removed');
    expect(removedRecord?.serverName).toBe('beta');
    expect(removedRecord?.removed).toEqual(['search']);
    expect(toNames(store.getVisibleTools(MAIN))).toEqual(['alpha:load']);
    expect(toNames(store.getVisibleTools(PEER))).toEqual(['alpha:load']);
  });

  it('无调用在飞时服务器工具增量全局可见并记录来源', () => {
    const store = createMcpSessionToolViewStore();
    store.openSession({ sessionId: MAIN });
    store.openSession({ sessionId: PEER });
    store.syncCatalog(makeCatalog({ alpha: ['load'] }));

    const changes = store.syncCatalog(makeCatalog({ alpha: ['load', 'extra'] }));
    expect(changes.some((item) => item.source === 'server-announce' && item.serverName === 'alpha')).toBe(true);
    expect(toNames(store.getVisibleTools(MAIN))).toContain('alpha:extra');
    expect(toNames(store.getVisibleTools(PEER))).toContain('alpha:extra');
  });

  it('可见工具按服务器名与工具名稳定排序', () => {
    const store = createMcpSessionToolViewStore();
    store.syncCatalog(makeCatalog({ zeta: ['b', 'a'], alpha: ['y', 'x'] }));
    expect(toNames(store.getVisibleTools(MAIN))).toEqual([
      'alpha:x',
      'alpha:y',
      'zeta:a',
      'zeta:b',
    ]);
  });

  it('变更记录按上限截断', () => {
    const store = createMcpSessionToolViewStore({ maxChangeRecords: 2 });
    store.syncCatalog(makeCatalog({ one: ['t'] }));
    store.syncCatalog(makeCatalog({ one: ['t'], two: ['t'] }));
    store.syncCatalog(makeCatalog({ one: ['t'], two: ['t'], three: ['t'] }));
    expect(store.getChangeRecords().length).toBe(2);
  });
});

describe('调用窗口重叠隔离', () => {
  it('重叠窗口内先结束的无关调用不获得他人懒加载工具', () => {
    const store = createMcpSessionToolViewStore();
    store.openSession({ sessionId: MAIN });
    store.openSession({ sessionId: PEER });
    store.syncCatalog(makeCatalog({ alpha: ['load'] }));

    store.beginCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load'] });
    store.beginCall({ sessionId: PEER, serverName: 'alpha', toolNames: ['load'] });
    store.syncCatalog(makeCatalog({ alpha: ['load', 'loaded'] }));

    const peerRecord = store.endCall({
      sessionId: PEER,
      serverName: 'alpha',
      toolNames: ['load', 'loaded'],
    });
    expect(peerRecord).toBeNull();
    expect(toNames(store.getVisibleTools(PEER))).toEqual(['alpha:load']);

    const mainRecord = store.endCall({
      sessionId: MAIN,
      serverName: 'alpha',
      toolNames: ['load', 'loaded'],
    });
    expect(mainRecord?.added).toEqual(['loaded']);
    expect(toNames(store.getVisibleTools(MAIN))).toEqual(['alpha:load', 'alpha:loaded']);
    expect(toNames(store.getVisibleTools(PEER))).toEqual(['alpha:load']);
  });

  it('重叠窗口内先结束的发起调用获得工具，后结束的调用不重复获得', () => {
    const store = createMcpSessionToolViewStore();
    store.openSession({ sessionId: MAIN });
    store.openSession({ sessionId: PEER });
    store.syncCatalog(makeCatalog({ alpha: ['load'] }));

    store.beginCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load'] });
    store.beginCall({ sessionId: PEER, serverName: 'alpha', toolNames: ['load'] });
    store.syncCatalog(makeCatalog({ alpha: ['load', 'loaded'] }));

    const mainRecord = store.endCall({
      sessionId: MAIN,
      serverName: 'alpha',
      toolNames: ['load', 'loaded'],
    });
    expect(mainRecord?.added).toEqual(['loaded']);
    expect(toNames(store.getVisibleTools(MAIN))).toEqual(['alpha:load', 'alpha:loaded']);

    const peerRecord = store.endCall({
      sessionId: PEER,
      serverName: 'alpha',
      toolNames: ['load', 'loaded'],
    });
    expect(peerRecord).toBeNull();
    expect(toNames(store.getVisibleTools(PEER))).toEqual(['alpha:load']);
  });

  it('同会话并发调用只产生一条新增记录', () => {
    const store = createMcpSessionToolViewStore();
    store.openSession({ sessionId: MAIN });
    store.syncCatalog(makeCatalog({ alpha: ['load'] }));

    store.beginCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load'] });
    store.beginCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load'] });
    store.syncCatalog(makeCatalog({ alpha: ['load', 'loaded'] }));

    const first = store.endCall({
      sessionId: MAIN,
      serverName: 'alpha',
      toolNames: ['load', 'loaded'],
    });
    const second = store.endCall({
      sessionId: MAIN,
      serverName: 'alpha',
      toolNames: ['load', 'loaded'],
    });
    expect(first?.added).toEqual(['loaded']);
    expect(second).toBeNull();
    const sessionRecords = store
      .getChangeRecords()
      .filter((item) => item.source === 'session-call');
    expect(sessionRecords.length).toBe(1);
  });
});

describe('视图状态容量与释放', () => {
  it('会话数量超过上限时淘汰最久未使用的视图', () => {
    const store = createMcpSessionToolViewStore({ maxSessions: 2 });
    store.openSession({ sessionId: MAIN });
    store.syncCatalog(makeCatalog({ alpha: ['load'] }));
    store.beginCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load'] });
    store.syncCatalog(makeCatalog({ alpha: ['load', 'loaded'] }));
    store.endCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load', 'loaded'] });
    expect(toNames(store.getVisibleTools(MAIN))).toEqual(['alpha:load', 'alpha:loaded']);

    store.openSession({ sessionId: PEER });
    store.openSession({ sessionId: SUB });
    // info MAIN 视图被淘汰，作用域授予一并释放
    expect(toNames(store.getVisibleTools(MAIN))).toEqual(['alpha:load']);
    store.openSession({ sessionId: MAIN });
    expect(toNames(store.getVisibleTools(MAIN))).toEqual(['alpha:load']);
  });

  it('closeSession 释放指定会话视图且不影响其他会话', () => {
    const store = createMcpSessionToolViewStore();
    store.openSession({ sessionId: MAIN });
    store.openSession({ sessionId: PEER });
    store.syncCatalog(makeCatalog({ alpha: ['load'] }));

    store.beginCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load'] });
    store.syncCatalog(makeCatalog({ alpha: ['load', 'loaded'] }));
    store.endCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load', 'loaded'] });
    store.beginCall({ sessionId: PEER, serverName: 'alpha', toolNames: ['load', 'loaded'] });
    store.endCall({ sessionId: PEER, serverName: 'alpha', toolNames: ['load', 'loaded'] });
    expect(toNames(store.getVisibleTools(MAIN))).toContain('alpha:loaded');
    expect(toNames(store.getVisibleTools(PEER))).toContain('alpha:loaded');

    store.closeSession(MAIN);
    expect(toNames(store.getVisibleTools(MAIN))).toEqual(['alpha:load']);
    expect(toNames(store.getVisibleTools(PEER))).toContain('alpha:loaded');
  });
});

describe('调用租约兜底', () => {
  it('调用超时后清理在飞标记并释放新增工具', () => {
    let clock = 0;
    const store = createMcpSessionToolViewStore({
      now: () => clock,
      callLeaseMs: 100,
    });
    store.openSession({ sessionId: MAIN });
    store.openSession({ sessionId: PEER });
    store.syncCatalog(makeCatalog({ alpha: ['load'] }));

    store.beginCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load'] });
    store.syncCatalog(makeCatalog({ alpha: ['load', 'loaded'] }));
    expect(toNames(store.getVisibleTools(PEER))).toEqual(['alpha:load']);

    clock = 200;
    expect(toNames(store.getVisibleTools(PEER))).toEqual(['alpha:load', 'alpha:loaded']);
    expect(
      store
        .getChangeRecords()
        .some((item) => item.source === 'call-timeout' && item.added.includes('loaded')),
    ).toBe(true);
  });
});

describe('服务器删除与调用结束', () => {
  it('调用期间被删除的服务器不会在结束调用时复活', () => {
    const store = createMcpSessionToolViewStore();
    store.openSession({ sessionId: MAIN });
    store.syncCatalog(makeCatalog({ alpha: ['load'] }));
    store.beginCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load'] });

    store.syncCatalog([]);
    expect(toNames(store.getVisibleTools(MAIN))).toEqual([]);

    const record = store.endCall({
      sessionId: MAIN,
      serverName: 'alpha',
      toolNames: ['load'],
    });
    expect(record).toBeNull();
    expect(toNames(store.getVisibleTools(MAIN))).toEqual([]);
  });
});
