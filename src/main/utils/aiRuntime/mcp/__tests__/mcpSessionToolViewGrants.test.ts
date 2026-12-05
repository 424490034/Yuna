/**
 * @jest-environment node
 */
// info 会话工具授权 entry/issuer 语义与关闭/恢复往返测试

import { createMcpSessionToolViewStore } from '../mcpSessionToolViewCore';
import type {
  McpServerToolCatalogEntry,
  McpVisibleToolRef,
} from '../mcpSessionToolViewTypes';

const MAIN = 'thread-9|main';

// info 构造目录
function makeCatalog(servers: Record<string, string[]>): McpServerToolCatalogEntry[] {
  return Object.entries(servers).map(([serverName, toolNames]) => ({ serverName, toolNames }));
}

// info 可见工具转为可比较字符串
function toNames(refs: readonly McpVisibleToolRef[]): string[] {
  return refs.map((ref) => `${ref.serverName}:${ref.toolName}`);
}

describe('会话工具授权 entry/issuer', () => {
  it('关闭会话返回本会话作用域授权，恢复后只重放自己的 entry', () => {
    const store = createMcpSessionToolViewStore();
    store.openSession({ sessionId: MAIN });
    store.syncCatalog(makeCatalog({ alpha: ['load'] }));
    store.beginCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load'] });
    store.syncCatalog(makeCatalog({ alpha: ['load', 'loaded'] }));
    store.endCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load', 'loaded'] });
    expect(toNames(store.getVisibleTools(MAIN))).toContain('alpha:loaded');

    const grants = store.closeSession(MAIN);
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatchObject({ serverName: 'alpha', toolName: 'loaded' });
    expect(grants[0]?.issuer).toBe(store.getIssuer());
    expect(typeof grants[0]?.entry).toBe('number');
    expect(toNames(store.getVisibleTools(MAIN))).not.toContain('alpha:loaded');

    store.openSession({ sessionId: MAIN });
    const applied = store.grantSession(MAIN, grants);
    expect(applied).toHaveLength(1);
    expect(toNames(store.getVisibleTools(MAIN))).toContain('alpha:loaded');
  });

  it('服务器删除后重新添加同名工具产生新 entry，旧授权失效', () => {
    const store = createMcpSessionToolViewStore();
    store.openSession({ sessionId: MAIN });
    store.syncCatalog(makeCatalog({ alpha: ['load'] }));
    store.beginCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load'] });
    store.syncCatalog(makeCatalog({ alpha: ['load', 'loaded'] }));
    store.endCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load', 'loaded'] });

    const grants = store.closeSession(MAIN);
    expect(grants).toHaveLength(1);

    // info 服务器整体移除再重新添加，同名工具获得新的 entry id
    store.syncCatalog([]);
    store.syncCatalog(makeCatalog({ alpha: ['load', 'loaded'] }));
    store.openSession({ sessionId: MAIN });
    expect(store.grantSession(MAIN, grants)).toHaveLength(0);
    expect(toNames(store.getVisibleTools(MAIN))).toContain('alpha:loaded');
  });

  it('不同 issuer 的授权被忽略', () => {
    const store = createMcpSessionToolViewStore({ issuer: 'issuer-a' });
    store.openSession({ sessionId: MAIN });
    store.syncCatalog(makeCatalog({ alpha: ['load'] }));
    store.beginCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load'] });
    store.syncCatalog(makeCatalog({ alpha: ['load', 'loaded'] }));
    const record = store.endCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load', 'loaded'] });
    expect(record?.added).toEqual(['loaded']);
    const grants = store.closeSession(MAIN);
    expect(grants).toHaveLength(1);

    store.openSession({ sessionId: MAIN });
    const forged = grants.map((grant) => ({ ...grant, issuer: 'issuer-b' }));
    expect(store.grantSession(MAIN, forged)).toHaveLength(0);
  });

  it('未开启的会话不能应用授权', () => {
    const store = createMcpSessionToolViewStore();
    store.syncCatalog(makeCatalog({ alpha: ['load'] }));
    expect(
      store.grantSession('missing', [
        { serverName: 'alpha', toolName: 'load', entry: 1, issuer: store.getIssuer() },
      ]),
    ).toHaveLength(0);
  });
});
