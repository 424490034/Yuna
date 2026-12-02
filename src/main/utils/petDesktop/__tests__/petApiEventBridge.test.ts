/**
 * petApiEventBridge — 事件推送、回执登记、超时与未注入兜底。
 *
 * @jest-environment node
 */
import {
  emitPetApiEvent,
  handlePetApiReply,
  requestPetApiReply,
  resetPetApiReplies,
  setPetApiEventSender,
  type PetApiEventPayload,
} from '../petApiEventBridge';

/** 已推送事件记录 */
let sent: PetApiEventPayload[] = [];

beforeEach(() => {
  jest.useFakeTimers();
  sent = [];
  resetPetApiReplies();
  setPetApiEventSender((_petId, payload) => {
    sent.push(payload);
  });
});

afterEach(() => {
  jest.useRealTimers();
  resetPetApiReplies();
});

describe('petApiEventBridge 事件桥', () => {
  it('未注入发送器时单向推送返回 false', () => {
    setPetApiEventSender(null);
    expect(emitPetApiEvent({ petId: 'main', type: 'say', text: 'x' })).toBe(false);
  });

  it('注入后单向推送交给渲染层', () => {
    expect(emitPetApiEvent({ petId: 'main', type: 'bubble-clear' })).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ petId: 'main', type: 'bubble-clear' });
  });

  it('请求回执：渲染层回执后立即返回结果', async () => {
    const pending = requestPetApiReply({ petId: 'main', type: 'whisper' }, 5000);
    /** 推送出的请求 id */
    const requestId = sent[0]?.requestId ?? '';
    expect(requestId).toBeTruthy();
    handlePetApiReply({ requestId, ok: true, text: '好呀' });
    await expect(pending).resolves.toMatchObject({ ok: true, text: '好呀' });
  });

  it('请求回执：超时返回 timeout', async () => {
    const pending = requestPetApiReply({ petId: 'main', type: 'say', text: 'x' }, 1000);
    jest.advanceTimersByTime(1000);
    await expect(pending).resolves.toMatchObject({ ok: false, error: 'timeout' });
  });

  it('未注入发送器时请求立即失败', async () => {
    setPetApiEventSender(null);
    await expect(requestPetApiReply({ petId: 'main', type: 'say', text: 'x' }, 1000)).resolves.toMatchObject({
      ok: false,
      error: 'bridge-unavailable',
    });
  });

  it('未知 requestId 的回执被忽略', () => {
    expect(() => handlePetApiReply({ requestId: 'ghost', ok: true })).not.toThrow();
  });

  it('并发请求按 requestId 各自收敛', async () => {
    const first = requestPetApiReply({ petId: 'main', type: 'whisper' }, 5000);
    const second = requestPetApiReply({ petId: 'second', type: 'whisper' }, 5000);
    /** 两个请求 id */
    const [idA, idB] = sent.map((item) => item.requestId ?? '');
    expect(idA).not.toBe(idB);
    handlePetApiReply({ requestId: idB, ok: true, text: 'B' });
    handlePetApiReply({ requestId: idA, ok: true, text: 'A' });
    await expect(first).resolves.toMatchObject({ text: 'A' });
    await expect(second).resolves.toMatchObject({ text: 'B' });
  });
});
