/**
 * usePetApiLockState — 锁状态订阅与到期惰性释放。
 */
import { act, renderHook } from '@testing-library/react';
import { PET_LOCK_STATE_CHANNEL, usePetApiLockState } from '../usePetApiLockState';
import type { PetLockStatePayload } from '../usePetApiLockState';

/** 锁状态通道推送回调（安装替身后由 hook 写入） */
let lockHandler: ((payload: unknown) => void) | null = null;

/** 安装 ipcRenderer.on 替身（仅接管锁状态通道） */
const installIpcBridge = (): void => {
  const target = window as unknown as {
    electron?: { ipcRenderer: { on: (channel: string, func: (payload: unknown) => void) => () => void } };
  };
  target.electron = {
    ipcRenderer: {
      on: (channel, func) => {
        if (channel === PET_LOCK_STATE_CHANNEL) {
          lockHandler = func;
        }
        return () => {
          if (channel === PET_LOCK_STATE_CHANNEL) {
            lockHandler = null;
          }
        };
      },
    },
  };
};

/** 推送一条锁状态 */
const pushLock = (payload: PetLockStatePayload): void => {
  act(() => {
    lockHandler?.(payload);
  });
};

describe('usePetApiLockState', () => {
  beforeEach(() => {
    lockHandler = null;
    installIpcBridge();
  });

  it('初始状态无锁', () => {
    const { result } = renderHook(() => usePetApiLockState());
    expect(result.current.isLocked('main')).toBe(false);
  });

  it('收到占用推送即视为锁定', () => {
    const { result } = renderHook(() => usePetApiLockState());
    pushLock({ petId: 'main', locked: true, expiresAt: Date.now() + 60_000 });
    expect(result.current.isLocked('main')).toBe(true);
  });

  it('收到释放推送即解锁', () => {
    const { result } = renderHook(() => usePetApiLockState());
    pushLock({ petId: 'main', locked: true, expiresAt: Date.now() + 60_000 });
    pushLock({ petId: 'main', locked: false });
    expect(result.current.isLocked('main')).toBe(false);
  });

  it('到期时间已过时惰性判定为解锁', () => {
    const { result } = renderHook(() => usePetApiLockState());
    pushLock({ petId: 'main', locked: true, expiresAt: Date.now() - 1 });
    expect(result.current.isLocked('main')).toBe(false);
  });

  it('占用推送缺 expiresAt 时按无期限记录（不立即过期）', () => {
    const { result } = renderHook(() => usePetApiLockState());
    pushLock({ petId: 'main', locked: true });
    expect(result.current.isLocked('main')).toBe(true);
  });

  it('实例之间互不影响', () => {
    const { result } = renderHook(() => usePetApiLockState());
    pushLock({ petId: 'sub', locked: true, expiresAt: Date.now() + 60_000 });
    expect(result.current.isLocked('sub')).toBe(true);
    expect(result.current.isLocked('main')).toBe(false);
  });

  it('卸载后不再响应推送', () => {
    const { result, unmount } = renderHook(() => usePetApiLockState());
    unmount();
    expect(lockHandler).toBeNull();
    expect(result.current.isLocked('main')).toBe(false);
  });
});
