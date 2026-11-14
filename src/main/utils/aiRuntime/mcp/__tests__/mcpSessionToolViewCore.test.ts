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
