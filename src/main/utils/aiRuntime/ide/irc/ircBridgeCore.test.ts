import {
  IrcBridgeCore,
  relayIrcMessage,
  type IrcBridgeHost,
  type IrcQueuedRecord,
} from './ircBridgeCore';

/** 记录构造 */
function makeRecord(id: string, from = 'a', to = 'b'): IrcQueuedRecord {
  return { id, from, to, body: `body-${id}`, ts: 1 };
}

/** 宿主桩（可切换 streaming / plan / disposed） */
function makeHost(state?: { streaming?: boolean; plan?: boolean; disposed?: boolean }): {
  host: IrcBridgeHost;
  steered: string[];
  appended: string[];
  woken: string[];
  relayed: string[];
} {
  const steered: string[] = [];
  const appended: string[] = [];
  const woken: string[] = [];
  const relayed: string[] = [];
  return {
    steered,
    appended,
    woken,
    relayed,
    host: {
      isDisposed: () => state?.disposed === true,
      isStreaming: () => state?.streaming === true,
      planModeEnabled: () => state?.plan === true,
      steer: (r) => steered.push(r.id),
      appendMessage: (r) => appended.push(r.id),
      wakeForIrc: (rs) => woken.push(...rs.map((r) => r.id)),
      relay: (r) => relayed.push(r.id),
    },
  };
}

describe('IrcBridgeCore', () => {
  it('busy 时入 interrupts 并下轮注入', async () => {
    const { host } = makeHost({ streaming: true });
    const bridge = new IrcBridgeCore(host);
    const outcome = await bridge.deliver(makeRecord('m1'));
    expect(outcome).toBe('injected');
    expect(bridge.hasInterrupts()).toBe(true);
    expect(bridge.drainPending().map((r) => r.id)).toEqual(['m1']);
  });

  it('busy 时父代理消息走 steer', async () => {
    const { host, steered } = makeHost({ streaming: true });
    const bridge = new IrcBridgeCore(host);
    await bridge.deliver(makeRecord('m1'), { fromParent: true });
    expect(steered).toEqual(['m1']);
    expect(bridge.hasInterrupts()).toBe(false);
  });

  it('步边界 aside 注入（interrupts 先于 asides）', () => {
    const { host } = makeHost();
    const bridge = new IrcBridgeCore(host);
    bridge.queueAside([makeRecord('a1')]);
    expect(bridge.hasAsides()).toBe(true);
    expect(bridge.drainPending().map((r) => r.id)).toEqual(['a1']);
  });

  it('池化期 deferredWake 暂存后回放（不参与 drainPending）', () => {
    const { host } = makeHost();
    const bridge = new IrcBridgeCore(host);
    bridge.queueDeferredWake([makeRecord('w1'), makeRecord('w2')]);
    expect(bridge.hasPending()).toBe(true);
    expect(bridge.drainPending()).toEqual([]);
    expect(bridge.drainDeferredWakes().map((r) => r.id)).toEqual(['w1', 'w2']);
    expect(bridge.hasPending()).toBe(false);
  });

  it('空闲且非 plan：唤醒新轮（woken）', async () => {
    const { host, woken, relayed } = makeHost();
    const bridge = new IrcBridgeCore(host);
    const outcome = await bridge.deliver(makeRecord('m1'));
    expect(outcome).toBe('woken');
    expect(woken).toEqual(['m1']);
    expect(relayed).toEqual(['m1']);
  });

  it('plan 模式：追加消息（injected）', async () => {
    const { host, appended } = makeHost({ plan: true });
    const bridge = new IrcBridgeCore(host);
    expect(await bridge.deliver(makeRecord('m1'))).toBe('injected');
    expect(appended).toEqual(['m1']);
  });

  it('disposed 会话投递抛错', async () => {
    const { host } = makeHost({ disposed: true });
    const bridge = new IrcBridgeCore(host);
    await expect(bridge.deliver(makeRecord('m1'))).rejects.toThrow();
  });

  it('clearPending / restorePending 往返', () => {
    const { host } = makeHost();
    const bridge = new IrcBridgeCore(host);
    bridge.queueAside([makeRecord('a1')]);
    const snapshot = bridge.clearPending();
    expect(bridge.hasPending()).toBe(false);
    bridge.restorePending(snapshot);
    expect(bridge.drainPending().map((r) => r.id)).toEqual(['a1']);
  });

  it('relayIrcMessage 转发宿主 relay', () => {
    const { host, relayed } = makeHost();
    relayIrcMessage(host, makeRecord('r1'));
    expect(relayed).toEqual(['r1']);
  });
});
