import { AgentRegistryCore, type RegistryEvent } from './agentRegistryCore';

describe('AgentRegistryCore', () => {
  beforeEach(() => {
    AgentRegistryCore.resetGlobalForTests();
  });

  it('注册 / 查询 / 列表', () => {
    const registry = AgentRegistryCore.global();
    const ref = registry.register({ id: 'main', displayName: '主代理', kind: 'main' });
    expect(ref.status).toBe('running');
    expect(ref.createdAt).toBeGreaterThan(0);
    expect(registry.get('main')?.displayName).toBe('主代理');
    registry.register({ id: 'sub1', displayName: '子1', kind: 'sub', parentId: 'main' });
    expect(registry.list().map((entry) => entry.id)).toEqual(['main', 'sub1']);
  });

  it('listVisibleTo 排除自身、advisor 与非活跃态', () => {
    const registry = AgentRegistryCore.global();
    registry.register({ id: 'main', displayName: '主', kind: 'main' });
    registry.register({ id: 'sub-running', displayName: 'r', kind: 'sub' });
    registry.register({ id: 'sub-idle', displayName: 'i', kind: 'sub', status: 'idle' });
    registry.register({ id: 'sub-parked', displayName: 'p', kind: 'sub', status: 'parked' });
    registry.register({ id: 'advisor-1', displayName: 'a', kind: 'advisor', status: 'idle' });
    const visible = registry.listVisibleTo('main').map((entry) => entry.id);
    expect(visible).toEqual(['sub-running', 'sub-idle']);
  });

  it('setStatus 更新状态并触发 status_changed 事件', () => {
    const registry = AgentRegistryCore.global();
    const events: RegistryEvent[] = [];
    registry.onChange((event) => events.push(event));
    registry.register({ id: 'a', displayName: 'a', kind: 'sub' });
    expect(registry.setStatus('a', 'idle')).toBe(true);
    expect(registry.get('a')?.status).toBe('idle');
    expect(events.some((event) => event.type === 'status_changed')).toBe(true);
    // info 未知 id 返回 false
    expect(registry.setStatus('nope', 'idle')).toBe(false);
  });

  it('unregister 移除并触发 removed 事件', () => {
    const registry = AgentRegistryCore.global();
    const events: RegistryEvent[] = [];
    registry.register({ id: 'a', displayName: 'a', kind: 'sub' });
    registry.onChange((event) => events.push(event));
    expect(registry.unregister('a')).toBe(true);
    expect(registry.get('a')).toBeUndefined();
    expect(events.at(-1)?.type).toBe('removed');
  });

  it('attachSession / detachSession 更新 sessionFile 与 artifactsDir', () => {
    const registry = AgentRegistryCore.global();
    registry.register({ id: 'a', displayName: 'a', kind: 'sub' });
    expect(registry.attachSession('a', '/sessions/a.json', '/artifacts/a')).toBe(true);
    expect(registry.get('a')?.sessionFile).toBe('/sessions/a.json');
    expect(registry.get('a')?.artifactsDir).toBe('/artifacts/a');
    expect(registry.detachSession('a')).toBe(true);
    expect(registry.get('a')?.sessionFile).toBeNull();
  });

  it('onChange 返回取消订阅函数', () => {
    const registry = AgentRegistryCore.global();
    const events: RegistryEvent[] = [];
    const off = registry.onChange((event) => events.push(event));
    off();
    registry.register({ id: 'a', displayName: 'a', kind: 'sub' });
    expect(events).toHaveLength(0);
  });

  it('global 单例；resetGlobalForTests 清空', () => {
    const a = AgentRegistryCore.global();
    a.register({ id: 'x', displayName: 'x', kind: 'main' });
    expect(AgentRegistryCore.global().list()).toHaveLength(1);
    AgentRegistryCore.resetGlobalForTests();
    expect(AgentRegistryCore.global().list()).toHaveLength(0);
  });

  it('park 后 listVisibleTo 不可见；revive 回 running 可见', () => {
    const registry = AgentRegistryCore.global();
    registry.register({ id: 'main', displayName: 'main', kind: 'main' });
    registry.register({ id: 'sub', displayName: 'sub', kind: 'sub' });
    expect(registry.listVisibleTo('main').map((r) => r.id)).toEqual(['sub']);
    expect(registry.park('sub')).toBe(true);
    expect(registry.listVisibleTo('main')).toEqual([]);
    expect(registry.revive('sub')).toBe(true);
    expect(registry.get('sub')?.status).toBe('running');
    expect(registry.listVisibleTo('main').map((r) => r.id)).toEqual(['sub']);
  });

  it('advisor 恒不可见；revive 未知 id 返回 false', () => {
    const registry = AgentRegistryCore.global();
    registry.register({ id: 'main', displayName: 'main', kind: 'main' });
    registry.register({ id: 'adv', displayName: 'adv', kind: 'advisor' });
    expect(registry.listVisibleTo('main')).toEqual([]);
    expect(registry.revive('ghost')).toBe(false);
  });
});
