import { useCallback, useRef, useState } from 'react';
import type { AutoUpdateStatus } from '../types';

/** 带单调版本号的最新更新状态 */
export interface LatestUpdateStatus {
  /** 最新状态 */
  status: AutoUpdateStatus;
  /** 记录请求开始时的状态版本 */
  beginRequest: () => number;
  /** 仅在请求期间没有新状态时提交响应 */
  applyIfCurrent: (next: AutoUpdateStatus, requestVersion: number) => boolean;
  /** 提交来自主动操作或推送的新状态 */
  applyPush: (next: AutoUpdateStatus) => void;
}

/** 管理更新状态与请求时序：防止晚到的旧 HTTP 快照覆盖较新的推送状态 */
export const useLatestUpdateStatus = (): LatestUpdateStatus => {
  const [status, setStatus] = useState<AutoUpdateStatus>({ state: 'idle' });
  const versionRef = useRef(0);

  /** 读取当前状态版本 */
  const beginRequest = useCallback((): number => versionRef.current, []);

  /** 提交新状态并递增值版本 */
  const applyPush = useCallback((next: AutoUpdateStatus): void => {
    versionRef.current += 1;
    setStatus(next);
  }, []);

  /** 仅当请求开始后没有更新鲜的状态时提交 */
  const applyIfCurrent = useCallback(
    (next: AutoUpdateStatus, requestVersion: number): boolean => {
      if (versionRef.current !== requestVersion) return false;
      versionRef.current += 1;
      setStatus(next);
      return true;
    },
    [],
  );

  return { status, beginRequest, applyIfCurrent, applyPush };
};
