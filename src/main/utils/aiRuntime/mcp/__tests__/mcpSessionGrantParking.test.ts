/**
 * @jest-environment node
 */
// info MCP 会话授权停放与恢复重放测试

import { createMcpSessionToolViewStore } from '../mcpSessionToolViewCore';
import {
  createMcpSessionGrantParking,
  openAndRestoreMcpSessionGrants,
  parkMcpSessionGrants,
} from '../mcpSessionGrantParkingCore';

// info 主会话键
const MAIN = 'thread|main';

describe('MCP 会话授权停放', () => {
  it('关闭会话保存 grants，恢复后按 issuer/entry 重放可见工具', () => {
    const store = createMcpSessionToolViewStore({ issuer: 'issuer-a' });
    const parking = createMcpSessionGrantParking();
    store.openSession({ sessionId: MAIN });
    store.syncCatalog([{ serverName: 'alpha', toolNames: ['load'] }]);
    store.beginCall({ sessionId: MAIN, serverName: 'alpha', toolNames: [] });
    store.syncCatalog([{ serverName: 'alpha', toolNames: ['load'] }]);
    store.endCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load'] });

    const grants = parkMcpSessionGrants(store, MAIN, parking);
    expect(grants.length).toBeGreaterThan(0);
    expect(grants[0]).toMatchObject({ serverName: 'alpha', toolName: 'load', issuer: 'issuer-a' });
    expect(store.getVisibleTools(MAIN)).toEqual([]);

    const applied = openAndRestoreMcpSessionGrants(
      store,
      { sessionId: MAIN },
      parking,
    );
    expect(applied).toEqual(grants);
    expect(store.getVisibleTools(MAIN)).toEqual([{ serverName: 'alpha', toolName: 'load' }]);
  });

  it('不同 issuer 的停放授权恢复时被拒绝', () => {
    const source = createMcpSessionToolViewStore({ issuer: 'issuer-a' });
    const parking = createMcpSessionGrantParking();
    source.openSession({ sessionId: MAIN });
    source.syncCatalog([{ serverName: 'alpha', toolNames: ['load'] }]);
    source.beginCall({ sessionId: MAIN, serverName: 'alpha', toolNames: [] });
    source.syncCatalog([{ serverName: 'alpha', toolNames: ['load'] }]);
    source.endCall({ sessionId: MAIN, serverName: 'alpha', toolNames: ['load'] });
    const grants = parkMcpSessionGrants(source, MAIN, parking);

    const target = createMcpSessionToolViewStore({ issuer: 'issuer-b' });
    const applied = openAndRestoreMcpSessionGrants(target, { sessionId: MAIN }, parking);
    expect(grants.length).toBeGreaterThan(0);
    expect(applied).toEqual([]);
    expect(target.getVisibleTools(MAIN)).toEqual([]);
  });
});

