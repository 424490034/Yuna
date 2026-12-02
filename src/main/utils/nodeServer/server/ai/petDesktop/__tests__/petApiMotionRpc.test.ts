/**
 * petApiMotionRpc — 动作与位置通道单测。
 *
 * 覆盖：anim 锁门禁与参数校验、position 归一化夹取与模式回退、
 * throw 角度归一与力度夹取、playback 状态读取与未命中。
 *
 * @jest-environment node
 */
jest.mock('../../../../../petDesktop/petApiEventBridge', () => ({
  requestPetApiReply: jest.fn(),
  emitPetApiEvent: jest.fn(() => true),
}));

import { requestPetApiReply } from '../../../../../petDesktop/petApiEventBridge';
import { acquirePetLock, resetPetLocks } from '../../../../../petDesktop/petApiLock';
import petApiMotionRpc, { handleThrow } from '../petApiMotionRpc';

/** requestPetApiReply 替身（按用例改返回值） */
const replyMock = requestPetApiReply as jest.MockedFunction<typeof requestPetApiReply>;

/** 构造 handler 入参 */
const makeRequest = (body: Record<string, unknown>) =>
  ({
    source: 'test',
    requestBody: { body },
    responseBody: { body: {} },
  }) as unknown as Parameters<typeof petApiMotionRpc>[0];

/** 取一把有效锁 */
const takeLock = (): string => {
  const acquired = acquirePetLock({ petId: 'main' });
  if (!acquired.ok) {
    throw new Error('期望取锁成功');
  }
  return acquired.lockId;
};

beforeEach(() => {
  resetPetLocks();
  replyMock.mockReset();
  replyMock.mockResolvedValue({ requestId: 'r', ok: true });
});

describe('anim 通道', () => {
  it('无锁拒绝并返回 lock-required', async () => {
    const result = await petApiMotionRpc(makeRequest({ action: 'anim', name: 'wave' }));
    expect(result).toEqual({ ok: false, error: 'lock-required' });
    expect(replyMock).not.toHaveBeenCalled();
  });

  it('持锁但缺动画名与地址时返回 invalid-anim', async () => {
    const lockId = takeLock();
    const result = await petApiMotionRpc(makeRequest({ action: 'anim', lockId }));
    expect(result).toEqual({ ok: false, error: 'invalid-anim' });
  });

  it('url 非本机素材路由时拒绝（远程/内网地址不下发渲染层）', async () => {
    const lockId = takeLock();
    /** 任意远程地址（https/明文 http/协议相对） */
    const cases = ['https://example.com/a.webm', 'http://127.0.0.1:8080/x.webm', '//example.com/a.webm'];
    for (const url of cases) {
      const result = await petApiMotionRpc(makeRequest({ action: 'anim', lockId, url }));
      expect(result).toEqual({ ok: false, error: 'invalid-anim' });
    }
    expect(replyMock).not.toHaveBeenCalled();
  });

  it('url 为本机素材路由时放行并透传', async () => {
    const lockId = takeLock();
    replyMock.mockResolvedValue({ requestId: 'r', ok: true, playbackId: 'main:pack' });
    const result = await petApiMotionRpc(
      makeRequest({ action: 'anim', lockId, name: 'wave', url: '/pet-asset/pig/idle.webm' }),
    );
    expect(result).toEqual({ ok: true, playbackId: 'main:pack' });
    expect(replyMock).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'anim', name: 'wave', url: '/pet-asset/pig/idle.webm' }),
      expect.any(Number),
    );
  });

  it('持锁播放动画并回传 playbackId', async () => {
    const lockId = takeLock();
    replyMock.mockResolvedValue({ requestId: 'r', ok: true, playbackId: 'main:wave' });
    const result = await petApiMotionRpc(makeRequest({ action: 'anim', lockId, name: 'wave' }));
    expect(result).toEqual({ ok: true, playbackId: 'main:wave' });
    expect(replyMock).toHaveBeenCalledWith(
      expect.objectContaining({ petId: 'main', type: 'anim', name: 'wave' }),
      expect.any(Number),
    );
  });

  it('渲染层回执失败时透传原因', async () => {
    const lockId = takeLock();
    replyMock.mockResolvedValue({ requestId: 'r', ok: false, error: 'anim-not-found' });
    const result = await petApiMotionRpc(makeRequest({ action: 'anim', lockId, name: 'none' }));
    expect(result).toEqual({ ok: false, error: 'anim-not-found' });
  });
});

describe('position 通道', () => {
  it('归一化坐标越界时夹取到 0-1', async () => {
    const lockId = takeLock();
    replyMock.mockResolvedValue({ requestId: 'r', ok: true, position: { x: 1, y: 0 } });
    await petApiMotionRpc(makeRequest({ action: 'position', lockId, x: 9, y: -3 }));
    expect(replyMock).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'position', x: 1, y: 0, mode: 'direct' }),
      expect.any(Number),
    );
  });

  it('非法 mode 回退 direct', async () => {
    const lockId = takeLock();
    await petApiMotionRpc(
      makeRequest({ action: 'position', lockId, x: 0.2, y: 0.3, mode: 'teleport' }),
    );
    expect(replyMock).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'direct' }),
      expect.any(Number),
    );
  });

  it('合法 spring 模式透传', async () => {
    const lockId = takeLock();
    await petApiMotionRpc(
      makeRequest({ action: 'position', lockId, x: 0.2, y: 0.3, mode: 'spring' }),
    );
    expect(replyMock).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'spring' }),
      expect.any(Number),
    );
  });
});

describe('throw 通道', () => {
  it('角度取模归一到 0-360，力度夹取到 0-5', async () => {
    const lockId = takeLock();
    await handleThrow(makeRequest({ lockId, angle: 450, power: 99 }));
    expect(replyMock).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'throw', angle: 90, power: 5 }),
      expect.any(Number),
    );
  });

  it('负角度归一到正区间', async () => {
    const lockId = takeLock();
    await handleThrow(makeRequest({ lockId, angle: -90, power: 1 }));
    expect(replyMock).toHaveBeenCalledWith(
      expect.objectContaining({ angle: 270 }),
      expect.any(Number),
    );
  });

  it('无锁拒绝', async () => {
    const result = await handleThrow(makeRequest({ angle: 0, power: 1 }));
    expect(result).toEqual({ ok: false, error: 'lock-required' });
  });
});

describe('playback 通道', () => {
  it('缺 playbackId 返回 invalid-playback-id', async () => {
    const result = await petApiMotionRpc(makeRequest({ action: 'playback' }));
    expect(result).toEqual({ ok: false, error: 'invalid-playback-id' });
  });

  it('渲染层回传状态原样返回', async () => {
    const state = { currentTime: 1, duration: 2, paused: false, buffering: false, done: false };
    replyMock.mockResolvedValue({ requestId: 'r', ok: true, playback: state });
    const result = await petApiMotionRpc(
      makeRequest({ action: 'playback', playbackId: 'main:wave' }),
    );
    expect(result).toEqual({ ok: true, playback: state });
  });

  it('回执缺状态时返回 playback-not-found', async () => {
    replyMock.mockResolvedValue({ requestId: 'r', ok: true });
    const result = await petApiMotionRpc(
      makeRequest({ action: 'playback', playbackId: 'main:wave' }),
    );
    expect(result).toEqual({ ok: false, error: 'playback-not-found' });
  });

  it('wait 为真时按上限加余量等待', async () => {
    replyMock.mockResolvedValue({
      requestId: 'r',
      ok: true,
      playback: { currentTime: 2, duration: 2, paused: true, buffering: false, done: true },
    });
    await petApiMotionRpc(
      makeRequest({ action: 'playback', playbackId: 'main:wave', wait: true, timeoutMs: 1_000 }),
    );
    expect(replyMock).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'playback', wait: true, timeoutMs: 1_000 }),
      2_000,
    );
  });
});

describe('统一入口', () => {
  it('未知 action 返回 invalid-action', async () => {
    const result = await petApiMotionRpc(makeRequest({ action: 'unknown' }));
    expect(result).toEqual({ ok: false, error: 'invalid-action' });
  });
});
