/**
 * @jest-environment node
 */
// info 运行时挂载登记表的纯核心测试

import { createMcpMountStore } from '../mcpMountStoreCore';
import type { McpServerConfig } from '../types';

// info 构造最小 server 配置
function makeConfig(id: string, name: string): McpServerConfig {
  return {
    id,
    name,
    transport: 'stdio',
    command: 'node',
    args: [],
    env: {},
    autoStart: false,
    autoApproveTools: [],
    disabledTools: [],
    disabledAutoApproveTools: [],
    isTrusted: true,
    sortOrder: 0,
    isActive: true,
    shareWithOpenclaw: false,
    createdAt: 0,
    updatedAt: 0,
  };
}

describe('Mcp 挂载登记表', () => {
  it('挂载新 server 后 list 可见且来源为 mounted', () => {
    const store = createMcpMountStore();
    const result = store.mount({ config: makeConfig('m1', 'one') }, new Set());
    expect(result.ok).toBe(true);
    const list = store.list();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ serverId: 'm1', name: 'one', origin: 'mounted' });
  });

  it('同名挂载未声明 replace 时拒绝且不覆盖', () => {
    const store = createMcpMountStore();
    store.mount({ config: makeConfig('m1', 'one') }, new Set());
    expect(store.mount({ config: makeConfig('m1', 'two') }, new Set())).toEqual({
      ok: false,
      error: 'already-mounted',
    });
    expect(store.get('m1')?.name).toBe('one');
  });

  it('配置定义同名 server 时挂载被拒绝（配置胜出）', () => {
    const store = createMcpMountStore();
    expect(store.mount({ config: makeConfig('c1', 'conf') }, new Set(['c1']))).toEqual({
      ok: false,
      error: 'config-conflict',
    });
    expect(store.get('c1')).toBeUndefined();
  });

  it('replace 允许覆盖已挂载项', () => {
    const store = createMcpMountStore();
    store.mount({ config: makeConfig('m1', 'one') }, new Set());
    const result = store.mount({ config: makeConfig('m1', 'two'), replace: true }, new Set());
    expect(result.ok).toBe(true);
    expect(store.get('m1')?.name).toBe('two');
  });

  it('只允许卸载挂载来源，配置来源不可被卸载', () => {
    const store = createMcpMountStore();
    store.mount({ config: makeConfig('m1', 'one') }, new Set());
    expect(store.unmount('m1')).toBe(true);
    expect(store.get('m1')).toBeUndefined();
    expect(store.unmount('config-only')).toBe(false);
  });

  it('reload 后与配置定义同名的挂载被丢弃并返回（配置胜出）', () => {
    const store = createMcpMountStore();
    store.mount({ config: makeConfig('m1', 'one') }, new Set());
    store.mount({ config: makeConfig('m2', 'two') }, new Set());
    const dropped = store.reconcile(new Set(['m1']));
    expect(dropped.map((record) => record.serverId)).toEqual(['m1']);
    expect(store.list().map((record) => record.serverId)).toEqual(['m2']);
  });
});
