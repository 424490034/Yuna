// info Outbox 单测：同工单同会话有序、不同工单不阻塞、丢弃留档不重排、临时故障可重试、幂等不重发

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openSuperAgentStore, type SuperAgentStore } from './storeCore';
import { createReplyPort, type ReplyPort } from './replyCore';
import {
  ChannelSendError,
  createOutbox,
  type Outbox,
  type OutboxSender,
} from './outboxCore';
import type { ReplyReceipt } from './domainStore';

describe('Outbox 外发与回执', () => {
  let stateDir: string;
  let store: SuperAgentStore;
  let replies: ReplyPort;
  /** 实际发出的消息（ticketId:purpose 形式） */
  let sent: string[];

  beforeEach(() => {
    stateDir = mkdtempSync(join(tmpdir(), 'sa-outbox-'));
    store = openSuperAgentStore(stateDir);
    replies = createReplyPort(store.domain);
    sent = [];
  });

  afterEach(() => {
    store.close();
    rmSync(stateDir, { recursive: true, force: true });
  });

  /** 造一个记录发送顺序的 sender */
  const senderOf = (override?: (receipt: ReplyReceipt) => void): OutboxSender => ({
    async send(receipt: ReplyReceipt): Promise<void> {
      if (override) {
        override(receipt);
      }
      sent.push(`${receipt.ticketId ?? '-'}:${receipt.purpose}`);
    },
  });

  /** 入队一条确认回复 */
  const ackOf = (ticketId: string, triggerId: string, conversation = 'chat-1'): string =>
    replies.send({
      purpose: 'acknowledgement',
      text: `ack for ${ticketId}`,
      ticketId,
      triggerId,
      conversation,
    }).id;

  /** 入队一条答复 */
  const answerOf = (ticketId: string, triggerId: string, text: string, conversation = 'chat-1'): string =>
    replies.send({ purpose: 'answer', text, ticketId, triggerId, conversation }).id;

  it('同工单同会话严格按入队顺序发送', async () => {
    const outbox = createOutbox({ store: store.domain, sender: senderOf() });
    const ack = ackOf('T-1', 'trg-1');
    const answer = answerOf('T-1', 'trg-2', 'done');
    await outbox.drainWaiting();
    // info 确认必须先于结果到达
    expect(sent).toEqual(['T-1:acknowledgement', 'T-1:answer']);
    expect(store.domain.getReceipt(ack)?.status).toBe('sent');
    expect(store.domain.getReceipt(answer)?.status).toBe('sent');
  });

  it('不同工单同会话互不阻塞', async () => {
    const outbox = createOutbox({ store: store.domain, sender: senderOf() });
    ackOf('T-1', 'trg-1');
    ackOf('T-2', 'trg-2');
    await outbox.drainWaiting();
    expect(sent).toEqual(['T-1:acknowledgement', 'T-2:acknowledgement']);
  });

  it('首条被阻塞时后续同工单消息延后（Later 不计失败）', async () => {
    const outbox = createOutbox({
      store: store.domain,
      sender: senderOf((receipt) => {
        // info 首条发送必失败，模拟临时故障
        if (receipt.purpose === 'acknowledgement') {
          throw new Error('network down');
        }
      }),
    });
    const ack = ackOf('T-1', 'trg-1');
    const answer = answerOf('T-1', 'trg-2', 'done');
    await outbox.drainWaiting();

    // info 首条失败保留等待，后条因有序被挡
    expect(store.domain.getReceipt(ack)?.status).toBe('waiting');
    expect(store.domain.getReceipt(ack)?.attempts).toBe(1);
    expect(store.domain.getReceipt(answer)?.status).toBe('waiting');
    expect(store.domain.getReceipt(answer)?.attempts).toBe(0);
    expect(sent).toEqual([]);
  });

  it('确定性不可达即丢弃留档且永不重排', async () => {
    const outbox = createOutbox({
      store: store.domain,
      sender: senderOf(() => {
        throw new ChannelSendError('gone', 'the issue was deleted');
      }),
    });
    const id = ackOf('T-1', 'trg-1');
    const outcome = await outbox.deliver(id);
    expect(outcome).toBe('discarded');
    const receipt = store.domain.getReceipt(id);
    expect(receipt?.discarded).toBe('gone');
    // info 丢弃后不再出现在等待列表里
    expect(store.domain.listWaitingReceipts()).toHaveLength(0);
    // info 再投一次不会重发
    expect(await outbox.deliver(id)).toBe('sent');
    expect(sent).toEqual([]);
  });

  it('Source 不再监听该会话时同样丢弃', async () => {
    const outbox = createOutbox({
      store: store.domain,
      sender: senderOf(() => {
        throw new ChannelSendError('ignored');
      }),
    });
    const id = ackOf('T-1', 'trg-1');
    expect(await outbox.deliver(id)).toBe('discarded');
    expect(store.domain.getReceipt(id)?.discarded).toBe('ignored');
  });

  it('已发送的回执不会重复发送（幂等）', async () => {
    const outbox = createOutbox({ store: store.domain, sender: senderOf() });
    const id = ackOf('T-1', 'trg-1');
    await outbox.deliver(id);
    await outbox.deliver(id);
    expect(sent).toEqual(['T-1:acknowledgement']);
  });

  it('被撤回的回执不会被发出', async () => {
    const outbox = createOutbox({ store: store.domain, sender: senderOf() });
    const id = ackOf('T-1', 'trg-1');
    replies.withdraw(id);
    await outbox.deliver(id);
    expect(sent).toEqual([]);
  });

  it('drainWaiting 按 seq 升序处理并跳过已结算项', async () => {
    const outbox = createOutbox({ store: store.domain, sender: senderOf() });
    const first = ackOf('T-1', 'trg-1');
    ackOf('T-2', 'trg-2');
    await outbox.deliver(first);
    const outcomes = await outbox.drainWaiting();
    expect(outcomes).toEqual(['sent']);
    expect(sent).toEqual(['T-1:acknowledgement', 'T-2:acknowledgement']);
  });

  it('临时故障累计抛错，调用方可退避重试', async () => {
    /** 失败次数 */
    let failures = 1;
    const outbox: Outbox = createOutbox({
      store: store.domain,
      sender: senderOf(() => {
        if (failures > 0) {
          failures -= 1;
          throw new Error('transient');
        }
      }),
    });
    const id = ackOf('T-1', 'trg-1');
    await expect(outbox.deliver(id)).rejects.toThrow(/transient/);
    expect(store.domain.getReceipt(id)?.status).toBe('waiting');

    // info 重试成功
    expect(await outbox.deliver(id)).toBe('sent');
    expect(sent).toEqual(['T-1:acknowledgement']);
  });
});
