import { IrcBus, isIrcEnabled, type IrcDeliveryTarget, type IrcMessage } from './ircBusCore';

/** 构造投递目标桩（deliver 默认成功） */
function makeTarget(deliverImpl?: (agentId: string, message: IrcMessage) => Promise<'injected' | 'woken'>): {
  target: IrcDeliveryTarget;
  delivered: string[];
} {
  const delivered: string[] = [];
  return {
    delivered,
    target: {
      resolve: () => ({ deliverable: true }),
      deliver:
        deliverImpl ??
        (async (agentId, message) => {
          delivered.push(`${agentId}:${message.body}`);
          return 'injected';
        }),
    },
  };
}

describe('IrcBus', () => {
  beforeEach(() => {
    IrcBus.resetGlobalForTests();
  });

  it('send 实时投递不落 mailbox（injected）', async () => {
    const { target, delivered } = makeTarget();
    const bus = new IrcBus();
    bus.setDeliveryTarget(target);
    const receipt = await bus.send({ from: 'a', to: 'b', body: 'hi' });
    expect(receipt.outcome).toBe('injected');
    expect(delivered).toEqual(['b:hi']);
    expect(bus.unreadCount('b')).toBe(0);
  });

  it('投递失败落 mailbox（cap 100 溢出丢最旧）', async () => {
    const bus = new IrcBus();
    bus.setDeliveryTarget(
      makeTarget(async () => {
        throw new Error('busy');
      }).target,
    );
    for (let i = 0; i < 105; i += 1) {
      await bus.send({ from: 'a', to: 'b', body: `m${i}` });
    }
    expect(bus.unreadCount('b')).toBe(100);
    expect(bus.mailbox('b')[0].body).toBe('m5');
  });

  it('未注册收件人投递失败', async () => {
    const bus = new IrcBus();
    bus.setDeliveryTarget({ resolve: () => undefined, deliver: async () => 'injected' });
    const receipt = await bus.send({ from: 'a', to: 'ghost', body: 'x' });
    expect(receipt.outcome).toBe('failed');
  });

  it('wait 命中 mailbox 立即返回', async () => {
    const bus = new IrcBus();
    bus.setDeliveryTarget(
      makeTarget(async () => {
        throw new Error('busy');
      }).target,
    );
    await bus.send({ from: 'a', to: 'b', body: 'hi' });
    const message = await bus.wait('b', {}, 50);
    expect(message?.body).toBe('hi');
  });

  it('timeoutMs 到点返回 null', async () => {
    const bus = new IrcBus();
    bus.setDeliveryTarget(makeTarget().target);
    const message = await bus.wait('b', {}, 20);
    expect(message).toBeNull();
  });

  it('signal 中止抛错', async () => {
    const bus = new IrcBus();
    bus.setDeliveryTarget(makeTarget().target);
    const controller = new AbortController();
    const pending = bus.wait('b', {}, 0, controller.signal);
    controller.abort();
    await expect(pending).rejects.toThrow();
  });

  it('waiter 命中实时消息（injected）', async () => {
    const bus = new IrcBus();
    bus.setDeliveryTarget(makeTarget().target);
    const pending = bus.wait('b', { from: 'a' }, 100);
    await bus.send({ from: 'a', to: 'b', body: 'yo' });
    expect((await pending)?.body).toBe('yo');
  });

  it('parked 收件人经 revive 投递（revived）', async () => {
    const bus = new IrcBus();
    let revived = false;
    bus.setDeliveryTarget({
      resolve: () => ({ deliverable: true, needsRevive: true }),
      revive: async () => {
        revived = true;
        return true;
      },
      deliver: async () => 'injected',
    });
    const receipt = await bus.send({ from: 'a', to: 'b', body: 'x' });
    expect(receipt.outcome).toBe('revived');
    expect(revived).toBe(true);
  });

  it('isIrcEnabled：设置关闭 / 缺省启用 / 负深度拒绝', () => {
    expect(isIrcEnabled(undefined, 0)).toBe(true);
    expect(isIrcEnabled({ irc: false }, 0)).toBe(false);
    expect(isIrcEnabled({ irc: { enabled: false } }, 0)).toBe(false);
    expect(isIrcEnabled({ irc: { enabled: true } }, 1)).toBe(true);
    expect(isIrcEnabled({}, -1)).toBe(false);
  });
});
