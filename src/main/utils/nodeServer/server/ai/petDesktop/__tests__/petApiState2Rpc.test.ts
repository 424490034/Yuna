/**
 * petApiState2Rpc — 睡眠与外部数据通道单测。
 *
 * 覆盖：sleep 锁占用拒绝、wake 幂等、work-status 写入与清空、balance 派发、
 * environment 强刷透传、focus-session 结果透传、reload 重建、未知动作。
 *
 * @jest-environment node
 */
jest.mock('../../../../../petDesktop/petApiEventBridge', () => ({
  requestPetApiReply: jest.fn(),
}));
jest.mock('../../../../../petDesktop/petWeather', () => ({
  getEnvironment: jest.fn(),
}));
jest.mock('../../../../../petDesktop/petFocusThread', () => ({
  focusIdeThread: jest.fn(),
}));
jest.mock('../../../../../routerWin/kkDesktop/win', () => ({
  closeKKDesktopWin: jest.fn(),
  openKKDesktopWin: jest.fn(),
}));

import { requestPetApiReply } from '../../../../../petDesktop/petApiEventBridge';
import { getEnvironment } from '../../../../../petDesktop/petWeather';
import { focusIdeThread } from '../../../../../petDesktop/petFocusThread';
import { acquirePetLock, resetPetLocks } from '../../../../../petDesktop/petApiLock';
import { getPetApiStateSnapshot, resetPetApiState } from '../../../../../petDesktop/petApiState';
import petApiState2Rpc, { getPetApiWorkStatus, resetPetApiWorkStatus } from '../petApiState2Rpc';

/** 事件桥替身 */
const replyMock = requestPetApiReply as jest.MockedFunction<typeof requestPetApiReply>;

/** 构造 handler 入参 */
const makeRequest = (body: Record<string, unknown>) =>
  ({
    source: 'test',
    requestBody: { body },
    responseBody: { body: {} },
  }) as unknown as Parameters<typeof petApiState2Rpc>[0];

beforeEach(() => {
  resetPetLocks();
  resetPetApiState();
  resetPetApiWorkStatus();
  replyMock.mockReset();
  replyMock.mockResolvedValue({ requestId: 'r', ok: true });
  (getEnvironment as jest.Mock).mockReset();
  (focusIdeThread as jest.Mock).mockReset();
});

describe('sleep / wake', () => {
  it('锁占用期间拒绝睡下（lock-required）', async () => {
    acquirePetLock({ petId: 'main' });
    const result = await petApiState2Rpc(makeRequest({ action: 'sleep' }));
    expect(result).toEqual({ ok: false, error: 'lock-required' });
    expect(replyMock).not.toHaveBeenCalled();
  });

  it('无锁时派发睡下并按回执返回', async () => {
    const result = await petApiState2Rpc(makeRequest({ action: 'sleep' }));
    expect(result).toEqual({ ok: true });
    expect(replyMock).toHaveBeenCalledWith(
      expect.objectContaining({ petId: 'main', type: 'sleep' }),
      expect.any(Number),
    );
  });

  it('未配睡姿时透传 no-sleep-animations', async () => {
    replyMock.mockResolvedValue({ requestId: 'r', ok: false, error: 'no-sleep-animations' });
    const result = await petApiState2Rpc(makeRequest({ action: 'sleep' }));
    expect(result).toEqual({ ok: false, error: 'no-sleep-animations' });
  });

  it('wake 幂等：无论睡没睡都返回成功', async () => {
    const result = await petApiState2Rpc(makeRequest({ action: 'wake' }));
    expect(result).toEqual({ ok: true });
  });
});

describe('work-status 外部槽', () => {
  it('写入后读取到最后一次生效值并推入区块叶', async () => {
    await petApiState2Rpc(makeRequest({ action: 'work-status', state: 'running', task: '构建' }));
    expect(getPetApiWorkStatus()).toMatchObject({ state: 'running', task: '构建' });
    expect(getPetApiStateSnapshot().sections.workStatus.data).toMatchObject({ state: 'running' });
    await petApiState2Rpc(makeRequest({ action: 'work-status', state: 'idle', task: '等待' }));
    expect(getPetApiWorkStatus()).toMatchObject({ state: 'idle' });
  });

  it('空 state 视为清空（幂等）', async () => {
    await petApiState2Rpc(makeRequest({ action: 'work-status', state: 'running', task: '构建' }));
    await petApiState2Rpc(makeRequest({ action: 'work-status', state: '' }));
    expect(getPetApiWorkStatus()).toBeNull();
  });
});

describe('balance / environment / focus-session', () => {
  it('balance 派发到指定实例', async () => {
    await petApiState2Rpc(makeRequest({ action: 'balance', petId: 'sub' }));
    expect(replyMock).toHaveBeenCalledWith(
      expect.objectContaining({ petId: 'sub', type: 'balance' }),
      expect.any(Number),
    );
  });

  it('environment 透传 fresh 并推入 env 区块叶', async () => {
    /** 天气替身返回 */
    const env = { ok: true, city: '上海' } as unknown as Awaited<ReturnType<typeof getEnvironment>>;
    (getEnvironment as jest.Mock).mockResolvedValue(env);
    const result = await petApiState2Rpc(makeRequest({ action: 'environment', fresh: true }));
    expect(getEnvironment).toHaveBeenCalledWith({ fresh: true });
    expect(result).toEqual({ ok: true, environment: env });
    expect(getPetApiStateSnapshot().sections.env.data).toBe(env);
  });

  it('focus-session 失败时透传错误', async () => {
    (focusIdeThread as jest.Mock).mockResolvedValue({ ok: false, error: 'missing-threadId' });
    const result = await petApiState2Rpc(makeRequest({ action: 'focus-session', threadId: '' }));
    expect(result.ok).toBe(false);
    expect(result.error).toBe('missing-threadId');
  });

  it('focus-session 成功时推入会话区块叶', async () => {
    (focusIdeThread as jest.Mock).mockResolvedValue({ ok: true });
    const result = await petApiState2Rpc(
      makeRequest({ action: 'focus-session', threadId: 't-1' }),
    );
    expect(result).toEqual({ ok: true, focus: { ok: true } });
    expect(getPetApiStateSnapshot().sections.focusSession.data).toEqual({ threadId: 't-1' });
  });
});

describe('reload 与兜底', () => {
  it('reload 返回成功', async () => {
    const result = await petApiState2Rpc(makeRequest({ action: 'reload' }));
    expect(result).toEqual({ ok: true });
  });

  it('未知 action 返回 invalid-action', async () => {
    const result = await petApiState2Rpc(makeRequest({ action: 'nope' }));
    expect(result).toEqual({ ok: false, error: 'invalid-action' });
  });
});
