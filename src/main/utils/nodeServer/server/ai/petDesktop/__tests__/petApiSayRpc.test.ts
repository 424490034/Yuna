/**
 * petApiSayRpc — 说话通道动作分发：锁门禁、参数字符串收窄、事件桥回执。
 *
 * @jest-environment node
 */
jest.mock('../../../../../petDesktop/petApiEventBridge', () => ({
  emitPetApiEvent: jest.fn(() => true),
  requestPetApiReply: jest.fn(),
}));

const mockLock: { current: { lockId: string; expiresAt: number } | null } = { current: null };
jest.mock('../../../../../petDesktop/petApiLock', () => ({
  getPetLock: jest.fn(() => mockLock.current),
}));

import petApiSayRpc from '../petApiSayRpc';
import { emitPetApiEvent, requestPetApiReply } from '../../../../../petDesktop/petApiEventBridge';

/** 构造请求 */
const call = (body: Record<string, unknown>) =>
  petApiSayRpc({ requestBody: { body }, responseBody: {} } as never);

beforeEach(() => {
  jest.clearAllMocks();
  mockLock.current = null;
});

describe('petApiSayRpc 说话通道', () => {
  test('whisper 走渲染层生成并回传正文与配图', async () => {
    (requestPetApiReply as jest.Mock).mockResolvedValue({
      requestId: 'r1',
      ok: true,
      text: '今天也要加油',
      image: '开心',
    });
    const resp = await call({ action: 'whisper', petId: 'main' });
    expect(resp).toEqual({ ok: true, text: '今天也要加油', image: '开心' });
  });

  test('whisper 渲染层失败时透传错误', async () => {
    (requestPetApiReply as jest.Mock).mockResolvedValue({ requestId: 'r1', ok: false, error: 'llm-down' });
    expect(await call({ action: 'whisper' })).toEqual({ ok: false, error: 'llm-down' });
  });

  test('broadcast 无锁返回 lock-required', async () => {
    expect(await call({ action: 'broadcast', petId: 'main', text: '你好' })).toEqual({
      ok: false,
      error: 'lock-required',
    });
    expect(requestPetApiReply).not.toHaveBeenCalled();
  });

  test('broadcast 锁 id 不匹配返回 lock-lost（归属他人）', async () => {
    mockLock.current = { lockId: 'lock-a', expiresAt: Date.now() + 10_000 };
    expect(await call({ action: 'broadcast', petId: 'main', lockId: 'lock-b', text: 'hi' })).toEqual({
      ok: false,
      error: 'lock-lost',
      cause: 'owned-by-other',
    });
  });

  test('broadcast 持锁且文本非空时投喂成功', async () => {
    mockLock.current = { lockId: 'lock-a', expiresAt: Date.now() + 10_000 };
    (requestPetApiReply as jest.Mock).mockResolvedValue({ requestId: 'r2', ok: true });
    const resp = await call({
      action: 'broadcast',
      petId: 'main',
      lockId: 'lock-a',
      text: '  开会啦  ',
      speak: true,
    });
    expect(resp).toEqual({ ok: true, text: '开会啦' });
    /** 派发负载含清洗后文本与念出开关 */
    const payload = (requestPetApiReply as jest.Mock).mock.calls[0][0];
    expect(payload).toMatchObject({ petId: 'main', type: 'say', text: '开会啦', speak: true });
  });

  test('broadcast 空文本拒绝', async () => {
    mockLock.current = { lockId: 'lock-a', expiresAt: Date.now() + 10_000 };
    expect(await call({ action: 'broadcast', petId: 'main', lockId: 'lock-a', text: '  ' })).toEqual({
      ok: false,
      error: 'invalid-text',
    });
  });

  test('bubble-clear 持锁时单向推送且不等回执', async () => {
    mockLock.current = { lockId: 'lock-a', expiresAt: Date.now() + 10_000 };
    expect(await call({ action: 'bubble-clear', petId: 'main', lockId: 'lock-a' })).toEqual({
      ok: true,
    });
    expect(emitPetApiEvent).toHaveBeenCalledWith({ petId: 'main', type: 'bubble-clear' });
    expect(requestPetApiReply).not.toHaveBeenCalled();
  });

  test('未知动作显式拒绝', async () => {
    expect(await call({ action: 'nope' })).toEqual({ ok: false, error: 'invalid-action' });
  });
});
