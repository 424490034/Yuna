/**
 * petApiLockRpc — 对外 API 占用锁通道单测。
 *
 * 覆盖：acquire 新建/续期/冲突、ttl 夹取、release 幂等与缺省锁 id、
 * status 查询、取锁后叫醒派发、未知 op。
 *
 * @jest-environment node
 */
jest.mock('../../../../../petDesktop/petApiEventBridge', () => ({
  requestPetApiReply: jest.fn(async () => ({ requestId: 'r', ok: true })),
  emitPetApiEvent: jest.fn(() => true),
  sendPetApiChannel: jest.fn(() => true),
  PET_LOCK_STATE_CHANNEL: 'pet-api:lock',
}));

import { requestPetApiReply } from '../../../../../petDesktop/petApiEventBridge';
import { resetPetLocks } from '../../../../../petDesktop/petApiLock';
import { resetPetApiState } from '../../../../../petDesktop/petApiState';
import petApiLockRpc from '../petApiLockRpc';

/** 事件桥替身 */
const replyMock = requestPetApiReply as jest.MockedFunction<typeof requestPetApiReply>;

/** 构造 handler 入参 */
const makeRequest = (body: Record<string, unknown>) =>
  ({
    source: 'test',
    requestBody: { body },
    responseBody: { body: {} },
  }) as unknown as Parameters<typeof petApiLockRpc>[0];

beforeEach(() => {
  resetPetLocks();
  resetPetApiState();
  replyMock.mockReset();
  replyMock.mockResolvedValue({ requestId: 'r', ok: true });
  jest.useFakeTimers();
  jest.setSystemTime(1_000_000);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('acquire 取锁', () => {
  it('新建锁返回 lockId 与到期时间并派发叫醒', async () => {
    const result = await petApiLockRpc(makeRequest({ op: 'acquire', ttlMs: 5_000 }));
    expect(result.ok).toBe(true);
    expect(result.lockId).toBeTruthy();
    expect(result.expiresAt).toBe(1_005_000);
    expect(replyMock).toHaveBeenCalledWith(
      expect.objectContaining({ petId: 'main', type: 'wake' }),
      expect.any(Number),
    );
  });

  it('他人持有时再取锁返回 lock-required', async () => {
    await petApiLockRpc(makeRequest({ op: 'acquire' }));
    const second = await petApiLockRpc(makeRequest({ op: 'acquire' }));
    expect(second).toEqual({ ok: false, error: 'lock-required' });
  });

  it('携带相同 lockId 时续期成功', async () => {
    const first = await petApiLockRpc(makeRequest({ op: 'acquire', ttlMs: 5_000 }));
    const renewed = await petApiLockRpc(
      makeRequest({ op: 'acquire', lockId: first.lockId, ttlMs: 8_000 }),
    );
    expect(renewed.ok).toBe(true);
    expect(renewed.lockId).toBe(first.lockId);
    expect(renewed.expiresAt).toBe(1_008_000);
  });

  it('ttlMs 小于下限时夹取到 1 秒', async () => {
    const result = await petApiLockRpc(makeRequest({ op: 'acquire', ttlMs: 1 }));
    expect(result.expiresAt).toBe(1_001_000);
  });

  it('ttlMs 超过上限时夹取到 10 分钟', async () => {
    const result = await petApiLockRpc(makeRequest({ op: 'acquire', ttlMs: 99_999_999 }));
    expect(result.expiresAt).toBe(1_600_000);
  });

  it('携带他人 lockId 返回 lock-lost 与原因', async () => {
    await petApiLockRpc(makeRequest({ op: 'acquire' }));
    const stolen = await petApiLockRpc(makeRequest({ op: 'acquire', lockId: 'other' }));
    expect(stolen).toEqual({ ok: false, error: 'lock-lost', cause: 'owned-by-other' });
  });
});

describe('release 释放', () => {
  it('按当前锁释放并返回 released=true', async () => {
    const acquired = await petApiLockRpc(makeRequest({ op: 'acquire' }));
    const result = await petApiLockRpc(makeRequest({ op: 'release', lockId: acquired.lockId }));
    expect(result).toEqual({ ok: true, released: true });
  });

  it('未传 lockId 时拒绝释放（不允许按当前锁缺省释放）', async () => {
    await petApiLockRpc(makeRequest({ op: 'acquire' }));
    const result = await petApiLockRpc(makeRequest({ op: 'release' }));
    expect(result).toEqual({ ok: false, error: 'invalid-request' });
  });

  it('重复释放幂等（第二次 released=false 且不再推送释放态）', async () => {
    /** 事件桥通道推送替身 */
    const { sendPetApiChannel } = jest.requireMock('../../../../../petDesktop/petApiEventBridge') as {
      sendPetApiChannel: jest.Mock;
    };
    /** 状态推送模块替身 */
    const stateMock = jest.requireMock('../../../../../petDesktop/petApiState') as {
      pushPetApiPetLeaf: jest.Mock;
    };
    const acquired = await petApiLockRpc(makeRequest({ op: 'acquire' }));
    await petApiLockRpc(makeRequest({ op: 'release', lockId: acquired.lockId }));
    stateMock.pushPetApiPetLeaf.mockClear();
    sendPetApiChannel.mockClear();
    const again = await petApiLockRpc(makeRequest({ op: 'release', lockId: acquired.lockId }));
    expect(again).toEqual({ ok: true, released: false });
    expect(stateMock.pushPetApiPetLeaf).not.toHaveBeenCalled();
    expect(sendPetApiChannel).not.toHaveBeenCalled();
  });
});

describe('status 与兜底', () => {
  it('无锁时 locked=false', async () => {
    const result = await petApiLockRpc(makeRequest({ op: 'status' }));
    expect(result).toEqual({ ok: true, locked: false });
  });

  it('持锁时返回锁信息', async () => {
    const acquired = await petApiLockRpc(makeRequest({ op: 'acquire' }));
    const result = await petApiLockRpc(makeRequest({ op: 'status' }));
    expect(result).toMatchObject({ ok: true, locked: true, lockId: acquired.lockId });
  });

  it('未知 op 返回 invalid-op', async () => {
    const result = await petApiLockRpc(makeRequest({ op: 'nope' }));
    expect(result).toEqual({ ok: false, error: 'invalid-op' });
  });
});
