// info 前端实时双向同步 Hook
// info 支持防抖、冲突检测与解决、脏检测、同步状态管理

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BidirectionalSyncOptions,
  BidirectionalSyncState,
  SyncOperationState,
  SyncErrorCode,
} from './types';

// info 默认比较函数（浅比较 JSON）
function defaultCompare<T>(a: T, b: T): boolean {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return a === b;
  }
}

// info 双向同步 Hook
// info 管理本地数据与远程数据的实时同步
export function useBidirectionalSync<T>(
  // info 同步键（用于标识数据）
  key: string,
  // info 初始值
  initialValue: T,
  // info 同步配置
  options: BidirectionalSyncOptions<T>,
): {
  // info 当前值
  value: T;
  // info 设置值（触发同步）
  setValue: (value: T | ((prev: T) => T)) => void;
  // info 同步状态
  state: BidirectionalSyncState<T>;
  // info 强制同步
  forceSync: () => Promise<void>;
  // info 解决冲突
  resolveConflict: (resolved: T) => void;
} {
  const {
    loadRemote,
    saveRemote,
    debounceMs = 500,
    compare = defaultCompare,
    onConflict,
  } = options;

  // info 使用 ref 存储回调函数，避免因函数引用变化导致无限循环
  const loadRemoteRef = useRef(loadRemote);
  loadRemoteRef.current = loadRemote;
  const saveRemoteRef = useRef(saveRemote);
  saveRemoteRef.current = saveRemote;
  const compareRef = useRef(compare);
  compareRef.current = compare;
  const onConflictRef = useRef(onConflict);
  onConflictRef.current = onConflict;

  // info 本地值
  const [value, setValueInternal] = useState<T>(initialValue);
  // info 远程基准值（用于脏检测）
  const remoteBaseRef = useRef<T>(initialValue);
  // info 同步状态
  const [syncState, setSyncState] = useState<BidirectionalSyncState<T>>({
    isSynced: true,
    isDirty: false,
    hasConflict: false,
    operationState: SyncOperationState.IDLE,
  });
  // info 防抖定时器
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // info 是否正在同步
  const syncingRef = useRef(false);
  // info 组件是否已挂载
  const mountedRef = useRef(true);

  // info 组件卸载时清理
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  // info 初始加载远程数据
  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      setSyncState((prev) => ({
        ...prev,
        operationState: SyncOperationState.LOADING,
      }));

      try {
        const remote = await loadRemoteRef.current(key);
        if (cancelled || !mountedRef.current) return;

        if (remote !== null) {
          remoteBaseRef.current = remote;
          setValueInternal(remote);
          setSyncState((prev) => ({
            ...prev,
            isSynced: true,
            isDirty: false,
            operationState: SyncOperationState.IDLE,
          }));
        } else {
          setSyncState((prev) => ({
            ...prev,
            operationState: SyncOperationState.IDLE,
          }));
        }
      } catch (err) {
        if (cancelled || !mountedRef.current) return;
        setSyncState((prev) => ({
          ...prev,
          isSynced: false,
          operationState: SyncOperationState.ERROR,
          error: {
            code: SyncErrorCode.INTERNAL_ERROR,
            message: err instanceof Error ? err.message : '加载远程数据失败',
          },
        }));
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [key]);

  // info 设置值（带防抖同步）
  const setValue = useCallback(
    (newValue: T | ((prev: T) => T)) => {
      const resolvedValue =
        typeof newValue === 'function'
          ? (newValue as (prev: T) => T)(value)
          : newValue;

      setValueInternal(resolvedValue);

      // info 检查是否脏数据
      const isDirty = !compareRef.current(resolvedValue, remoteBaseRef.current);
      setSyncState((prev) => ({
        ...prev,
        isDirty,
        isSynced: !isDirty,
      }));

      // info 防抖后同步到远程
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }

      debounceTimerRef.current = setTimeout(async () => {
        if (!mountedRef.current) return;

        setSyncState((prev) => ({
          ...prev,
          operationState: SyncOperationState.LOADING,
        }));

        try {
          await saveRemoteRef.current(key, resolvedValue);
          if (!mountedRef.current) return;

          remoteBaseRef.current = resolvedValue;
          setSyncState((prev) => ({
            ...prev,
            isSynced: true,
            isDirty: false,
            hasConflict: false,
            lastSyncTime: Date.now(),
            operationState: SyncOperationState.IDLE,
          }));
        } catch (err) {
          if (!mountedRef.current) return;
          setSyncState((prev) => ({
            ...prev,
            isSynced: false,
            operationState: SyncOperationState.ERROR,
            error: {
              code: SyncErrorCode.INTERNAL_ERROR,
              message: err instanceof Error ? err.message : '同步失败',
            },
          }));
        }
      }, debounceMs);
    },
    [key, value, debounceMs],
  );

  // info 强制同步
  const forceSync = useCallback(async () => {
    if (syncingRef.current) return;
    syncingRef.current = true;

    setSyncState((prev) => ({
      ...prev,
      operationState: SyncOperationState.LOADING,
    }));

    try {
      // info 先加载远程最新数据
      const remote = await loadRemoteRef.current(key);
      if (!mountedRef.current) return;

      const currentLocal = value;

      if (remote !== null && !compareRef.current(currentLocal, remote)) {
        // info 冲突检测
        const isLocalDirty = !compareRef.current(currentLocal, remoteBaseRef.current);

        if (isLocalDirty) {
          // info 本地和远程都有修改，冲突
          const conflictHandler = onConflictRef.current;
          if (conflictHandler) {
            const resolved = conflictHandler(currentLocal, remote);
            remoteBaseRef.current = resolved;
            setValueInternal(resolved);
            await saveRemoteRef.current(key, resolved);
            setSyncState((prev) => ({
              ...prev,
              isSynced: true,
              isDirty: false,
              hasConflict: false,
              lastSyncTime: Date.now(),
              operationState: SyncOperationState.IDLE,
            }));
          } else {
            // info 无冲突解决回调，标记冲突
            setSyncState((prev) => ({
              ...prev,
              hasConflict: true,
              localValue: currentLocal,
              remoteValue: remote,
              isSynced: false,
              operationState: SyncOperationState.IDLE,
            }));
          }
        } else {
          // info 仅远程有修改，更新本地
          remoteBaseRef.current = remote;
          setValueInternal(remote);
          setSyncState((prev) => ({
            ...prev,
            isSynced: true,
            isDirty: false,
            lastSyncTime: Date.now(),
            operationState: SyncOperationState.IDLE,
          }));
        }
      } else {
        // info 数据一致
        setSyncState((prev) => ({
          ...prev,
          isSynced: true,
          isDirty: false,
          lastSyncTime: Date.now(),
          operationState: SyncOperationState.IDLE,
        }));
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setSyncState((prev) => ({
        ...prev,
        operationState: SyncOperationState.ERROR,
        error: {
          code: SyncErrorCode.INTERNAL_ERROR,
          message: err instanceof Error ? err.message : '强制同步失败',
        },
      }));
    } finally {
      syncingRef.current = false;
    }
  }, [key, value]);

  // info 解决冲突
  const resolveConflict = useCallback(
    (resolved: T) => {
      remoteBaseRef.current = resolved;
      setValueInternal(resolved);
      setSyncState((prev) => ({
        ...prev,
        hasConflict: false,
        isDirty: false,
        isSynced: true,
        localValue: undefined,
        remoteValue: undefined,
      }));

      // info 保存解决后的值到远程
      saveRemoteRef.current(key, resolved).catch(() => {});
    },
    [key],
  );

  const state = useMemo(
    () => syncState,
    [syncState],
  );

  return {
    value,
    setValue,
    state,
    forceSync,
    resolveConflict,
  };
}