import { AgentRegistryCore } from '../registry/agentRegistryCore';
import { IRC_BROADCAST_DENIED, resolveIrcBroadcastGate } from './ircBroadcastGuardCore';

/** 注册表查找函数（与装配侧同一数据源） */
function lookup(agentId: string): ReturnType<AgentRegistryCore['get']> {
  return AgentRegistryCore.global().get(agentId);
}

describe('resolveIrcBroadcastGate', () => {
  beforeEach(() => {
    AgentRegistryCore.resetGlobalForTests();
  });

  it('主代理允许广播', () => {
    AgentRegistryCore.global().register({ id: 'main', displayName: '主代理', kind: 'main' });
    expect(resolveIrcBroadcastGate('main', lookup)).toEqual({ ok: true });
  });

  it('子代理广播被拒绝并指向显式目标', () => {
    AgentRegistryCore.global().register({ id: 'sub-1', displayName: '子代理', kind: 'sub' });
    const decision = resolveIrcBroadcastGate('sub-1', lookup);
    expect(decision.ok).toBe(false);
    expect(decision.error).toBe(IRC_BROADCAST_DENIED);
    expect(decision.error).toContain('agent://<id>');
  });

  it('advisor 与未登记发送者同样拒绝（fail-closed）', () => {
    AgentRegistryCore.global().register({ id: 'adv-1', displayName: '顾问', kind: 'advisor', status: 'idle' });
    expect(resolveIrcBroadcastGate('adv-1', lookup).ok).toBe(false);
    expect(resolveIrcBroadcastGate('ghost', lookup).ok).toBe(false);
  });
});
