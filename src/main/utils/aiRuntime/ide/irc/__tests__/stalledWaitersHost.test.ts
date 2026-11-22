// info 停滞等待者宿主单测：真实注册表 + IRC 回复状态合成等待边，守卫按对去重
import { AgentRegistryCore } from '../../registry/agentRegistryCore';
import { IrcBus, type IrcDeliveryTarget } from '../ircBusCore';
import {
  resetStalledWaitersForTest,
  takeStalledWaiterNotice,
} from '../stalledWaitersHost';

/** 可投递目标：记录实时投递并返回注入态 */
function makeTarget(): IrcDeliveryTarget {
  return {
    resolve: () => ({ deliverable: true }),
    deliver: async () => 'injected',
  };
}

describe('stalledWaitersHost', () => {
  beforeEach(() => {
    AgentRegistryCore.resetGlobalForTests();
    IrcBus.resetGlobalForTests();
    resetStalledWaitersForTest();
    IrcBus.global().setDeliveryTarget(makeTarget());
  });

  afterEach(() => {
    IrcBus.global().setDeliveryTarget(undefined);
  });

  it('对端承诺回复后，被问方轮次结束提醒一次', async () => {
    AgentRegistryCore.global().register({
      id: 'main',
      displayName: 'main',
      kind: 'main',
    });
    AgentRegistryCore.global().register({
      id: 'peer',
      displayName: 'peer',
      kind: 'sub',
    });
    const bus = IrcBus.global();
    await bus.send({ from: 'peer', to: 'main', body: 'can you review?' });
    await bus.send({ from: 'peer', to: 'main', body: 'working on it', progress: true });
    expect(typeof bus.lastMessageAt('peer', 'main')).toBe('number');

    const first = takeStalledWaiterNotice('main', 10_000);
    expect(first).toContain('peer');
    expect(first).toContain('agent://<id>');
    // info 同一 (等待者, 提问) 对只提醒一次
    expect(takeStalledWaiterNotice('main', 11_000)).toBeUndefined();
  });

  it('未承诺的对端提问不触发提醒', async () => {
    AgentRegistryCore.global().register({
      id: 'main',
      displayName: 'main',
      kind: 'main',
    });
    AgentRegistryCore.global().register({
      id: 'peer',
      displayName: 'peer',
      kind: 'sub',
    });
    await IrcBus.global().send({ from: 'peer', to: 'main', body: 'fyi' });
    expect(takeStalledWaiterNotice('main', 10_000)).toBeUndefined();
  });

  it('无等待者时返回 undefined', () => {
    AgentRegistryCore.global().register({
      id: 'main',
      displayName: 'main',
      kind: 'main',
    });
    expect(takeStalledWaiterNotice('main')).toBeUndefined();
  });
});
