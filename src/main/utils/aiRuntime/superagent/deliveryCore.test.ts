// info 投递幂等单测：幂等键派生、三重来源检查、来源标签、重启收敛

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openSuperAgentStore, type SuperAgentStore } from './storeCore';
import {
  DELIVERY_ID_PREFIX,
  deliveryKeyOf,
  deliveryRecordOf,
  deliveredBy,
  isSuperAgentMessage,
  messageIdOf,
  producerOf,
  shouldDeliver,
  unconfirmedDeliveries,
} from './deliveryCore';
import { createDeliveryPort, deliveryAllowed, type DeliveryRequest } from './deliveryPort';

/** 建临时状态目录 */
function withStore(fn: (store: SuperAgentStore, dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'sa-delivery-'));
  const store = openSuperAgentStore(dir);
  try {
    fn(store, dir);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

/** 组装一次投递请求 */
function requestOf(overrides: Partial<DeliveryRequest> = {}): DeliveryRequest {
  return { ticketId: 'T-1', assignmentId: 'A-1', inputIds: ['in-1'], ...overrides };
}

describe('deliveryCore 幂等键', () => {
  it('同一工单同一派工同一批输入得到同一个键', () => {
    const first = deliveryKeyOf({ ticketId: 'T-1', assignmentId: 'A-1', inputIds: ['in-1', 'in-2'] });
    const again = deliveryKeyOf({ ticketId: 'T-1', assignmentId: 'A-1', inputIds: ['in-1', 'in-2'] });
    expect(again).toBe(first);
  });

  it('输入顺序不同仍得到同一个键', () => {
    expect(deliveryKeyOf({ ticketId: 'T-1', assignmentId: 'A-1', inputIds: ['b', 'a'] })).toBe(
      deliveryKeyOf({ ticketId: 'T-1', assignmentId: 'A-1', inputIds: ['a', 'b'] }),
    );
  });

  it('换了派工或输入集合就是新键', () => {
    const base = deliveryKeyOf({ ticketId: 'T-1', assignmentId: 'A-1', inputIds: ['in-1'] });
    expect(deliveryKeyOf({ ticketId: 'T-1', assignmentId: 'A-2', inputIds: ['in-1'] })).not.toBe(base);
    expect(deliveryKeyOf({ ticketId: 'T-1', assignmentId: 'A-1', inputIds: ['in-2'] })).not.toBe(base);
  });

  it('消息 id 由请求键派生且可识别为系统投递', () => {
    const id = messageIdOf('T-1:A-1:in-1');
    expect(id.startsWith(`${DELIVERY_ID_PREFIX}:`)).toBe(true);
    expect(isSuperAgentMessage(id)).toBe(true);
    expect(isSuperAgentMessage('user-123')).toBe(false);
  });
});

describe('deliveryCore 来源标签', () => {
  it('系统投递标 superagent，人工消息标 user', () => {
    expect(producerOf(messageIdOf('T-1'))).toBe('superagent');
    expect(producerOf('msg-abc')).toBe('user');
  });

  it('系统消息已投递过则不再投递，人工消息允许重复', () => {
    const sources = {
      live: new Set(['superagent:T-1']),
      history: new Set<string>(),
      inbox: new Set<string>(),
    };
    expect(shouldDeliver('superagent:T-1', 'superagent', sources)).toBe(false);
    expect(shouldDeliver('superagent:T-1', 'user', sources)).toBe(true);
    expect(shouldDeliver('superagent:T-2', 'superagent', sources)).toBe(true);
  });
});

describe('deliveryCore 三重来源', () => {
  it('命中任一来源即视为已投递', () => {
    const live = deliveredBy('k', { live: new Set(['k']), history: new Set(), inbox: new Set() });
    const history = deliveredBy('k', { live: new Set(), history: new Set(['k']), inbox: new Set() });
    const inbox = deliveredBy('k', { live: new Set(), history: new Set(), inbox: new Set(['k']) });
    expect(live).toBe('live');
    expect(history).toBe('history');
    expect(inbox).toBe('inbox');
  });

  it('三个来源都未命中时视为未投递', () => {
    expect(deliveredBy('k', { live: new Set(), history: new Set(), inbox: new Set() })).toBeUndefined();
  });

  it('只有发送中状态的记录被列为未确认', () => {
    const records = [
      deliveryRecordOf({ id: 'a', ticketId: 'T-1', status: 'sent', at: 1 }),
      deliveryRecordOf({ id: 'b', ticketId: 'T-1', status: 'sending', at: 2 }),
    ];
    expect(unconfirmedDeliveries(records)).toEqual(['b']);
  });

  it('记录来源标签由键派生，不依赖调用方传值', () => {
    const record = deliveryRecordOf({
      id: `${DELIVERY_ID_PREFIX}:T-1:A-1:in-1`,
      ticketId: 'T-1',
      status: 'sent',
      at: 1,
    });
    expect(record.producer).toBe('superagent');
  });
});

describe('deliveryPort 幂等', () => {
  it('首次投递允许，确认后不再重复', () => {
    withStore((store) => {
      const port = createDeliveryPort({ store: store.domain });
      const request = requestOf();
      expect(deliveryAllowed(port, request)).toBe(true);
      port.begin(request);
      // info 在飞期间同样不允许重复投递
      expect(port.alreadyDelivered(request)).toBe('live');
      port.confirm(request);
      expect(port.alreadyDelivered(request)).toBe('live');
    });
  });

  it('不同批输入互不影响', () => {
    withStore((store) => {
      const port = createDeliveryPort({ store: store.domain });
      port.begin(requestOf({ inputIds: ['in-1'] }));
      port.confirm(requestOf({ inputIds: ['in-1'] }));
      expect(port.alreadyDelivered(requestOf({ inputIds: ['in-1'] }))).toBe('live');
      expect(port.alreadyDelivered(requestOf({ inputIds: ['in-2'] }))).toBeUndefined();
    });
  });

  it('投递失败撤销记账，允许重试', () => {
    withStore((store) => {
      const port = createDeliveryPort({ store: store.domain });
      const request = requestOf();
      port.begin(request);
      port.fail(request);
      expect(port.alreadyDelivered(request)).toBeUndefined();
      expect(store.domain.getDelivery(`superagent:T-1:A-1:in-1`)).toBeUndefined();
    });
  });

  it('重启后按库内已确认记录去重', () => {
    withStore((store) => {
      const first = createDeliveryPort({ store: store.domain });
      const request = requestOf();
      first.begin(request);
      first.confirm(request);

      // info 模拟进程重启：新端口，内存集合为空
      const second = createDeliveryPort({ store: store.domain });
      expect(second.alreadyDelivered(request)).toBe('history');
    });
  });

  it('重启时收敛未确认投递，避免重复投递', () => {
    withStore((store) => {
      const first = createDeliveryPort({ store: store.domain });
      const request = requestOf();
      // info 派发开始后进程退出，没有 confirm
      first.begin(request);

      const second = createDeliveryPort({ store: store.domain });
      expect(second.settleOnRestart()).toBe(1);
      expect(second.alreadyDelivered(request)).toBe('live');
      expect(store.domain.getDelivery('superagent:T-1:A-1:in-1')?.status).toBe('sent');
    });
  });

  it('待发队列里已有同一请求时视为已投递', () => {
    withStore((store) => {
      const inboxKeys = new Set(['superagent:T-1:A-1:in-1']);
      const port = createDeliveryPort({
        store: store.domain,
        inbox: (id) => inboxKeys.has(id),
      });
      expect(port.alreadyDelivered(requestOf())).toBe('inbox');
    });
  });

  it('系统消息不因来源标签被当成人的消息', () => {
    withStore((store) => {
      const port = createDeliveryPort({ store: store.domain });
      const request = requestOf();
      expect(port.alreadyDelivered(request)).toBeUndefined();
      // info 记录写库后来源标签必须是 superagent
      port.begin(request);
      expect(store.domain.getDelivery('superagent:T-1:A-1:in-1')?.producer).toBe('superagent');
    });
  });
});
