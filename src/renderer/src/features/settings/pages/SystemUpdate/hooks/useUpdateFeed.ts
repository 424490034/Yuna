import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AUTO_UPDATE_STATUS_CHANNEL,
  useAppVersion,
  useIdeUpdateRpc,
} from '../../../../../apis/autoUpdate';
import type { UpdateFeedController } from '../types';
import {
  createUpdateFailureStatus,
  createThrownFailureStatus,
  normalizeUpdateStatus,
  parseAutoUpdateStatus,
  resolveRpcError,
} from '../utils';
import { useLatestUpdateStatus } from './useLatestUpdateStatus';

/** 连接真实更新 RPC 与状态推送 */
export const useUpdateFeed = (): UpdateFeedController => {
  const [, fetchVersion] = useAppVersion();
  const [, fetchStatus] = useIdeUpdateRpc('auto-update:get-status');
  const [, fetchCheck] = useIdeUpdateRpc('auto-update:check');
  const [, fetchDownload] = useIdeUpdateRpc('auto-update:download');
  const [, fetchInstall] = useIdeUpdateRpc('auto-update:install');
  const [version, setVersion] = useState('');
  const { status, beginRequest, applyIfCurrent, applyPush } =
    useLatestUpdateStatus();
  const [checking, setChecking] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const checkingRef = useRef(false);
  const downloadingRef = useRef(false);
  const installingRef = useRef(false);
  /** 拉取最新状态；仅有请求期间无更新状态时提交响应 */
  const syncStatus = useCallback(
    async (fallback: string): Promise<void> => {
      const requestVersion = beginRequest();
      const response = (await fetchStatus())?.data;
      const parsed = parseAutoUpdateStatus(response);
      if (parsed) {
        applyIfCurrent(normalizeUpdateStatus(parsed), requestVersion);
      } else if (response?.ok === false) {
        applyIfCurrent(
          createUpdateFailureStatus(
            resolveRpcError(response, fallback),
            fallback,
          ),
          requestVersion,
        );
      }
    },
    [applyIfCurrent, beginRequest, fetchStatus],
  );
  /** 订阅与 IDE 面板相同的状态推送通道 */
  useEffect(() => {
    const unsubscribe = window.electron?.ipcRenderer.on<unknown>(
      AUTO_UPDATE_STATUS_CHANNEL,
      (payload) => {
        const next = parseAutoUpdateStatus(payload);
        if (!next) return;
        const normalized = normalizeUpdateStatus(next);
        if (normalized.state === 'error' && installingRef.current) {
          installingRef.current = false;
          setInstalling(false);
          setConfirmOpen(false);
        }
        applyPush(normalized);
      },
    );
    return () => unsubscribe?.();
  }, [applyPush]);
  /** 首次进入读取版本与初始更新状态 */
  useEffect(() => {
    let active = true;
    const load = async (): Promise<void> => {
      const requestVersion = beginRequest();
      const [versionResult, statusResult] = await Promise.allSettled([
        fetchVersion(),
        fetchStatus(),
      ]);
      if (!active) return;
      if (versionResult.status === 'fulfilled') {
        const nextVersion = versionResult.value?.data?.version;
        if (typeof nextVersion === 'string') setVersion(nextVersion);
      }
      if (statusResult.status === 'fulfilled') {
        const rawStatus = statusResult.value?.data;
        const nextStatus = parseAutoUpdateStatus(rawStatus);
        applyIfCurrent(
          nextStatus
            ? normalizeUpdateStatus(nextStatus)
            : createUpdateFailureStatus(
                resolveRpcError(rawStatus, ''),
                '暂时无法读取更新状态，请点“检查更新”重试',
              ),
          requestVersion,
        );
      } else {
        applyIfCurrent(
          { state: 'error', message: '无法连接更新服务，请稍后重试' },
          requestVersion,
        );
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [applyIfCurrent, beginRequest, fetchStatus, fetchVersion]);
  /** 手动检查更新（在途禁用，结束由 finally 释放） */
  const onCheck = useCallback((): void => {
    if (checkingRef.current) return;
    checkingRef.current = true;
    setChecking(true);
    applyPush({ state: 'checking' });
    const requestVersion = beginRequest();
    void (async () => {
      try {
        const response = (await fetchCheck())?.data;
        const parsed = parseAutoUpdateStatus(response);
        if (parsed) {
          applyIfCurrent(normalizeUpdateStatus(parsed), requestVersion);
        } else if (response?.ok === false) {
          applyIfCurrent(
            createUpdateFailureStatus(
              resolveRpcError(response, '检查更新失败，请稍后重试'),
              '检查更新失败，请稍后重试',
            ),
            requestVersion,
          );
        } else {
          await syncStatus('检查更新失败，请稍后重试');
        }
      } catch (error) {
        applyIfCurrent(
          createThrownFailureStatus(error, '无法连接更新服务，请稍后重试'),
          requestVersion,
        );
      } finally {
        checkingRef.current = false;
        setChecking(false);
      }
    })();
  }, [applyIfCurrent, applyPush, beginRequest, fetchCheck, syncStatus]);

  /** 下载可用更新（在途禁用，成功后同步最终状态） */
  const onDownload = useCallback((): void => {
    if (downloadingRef.current) return;
    downloadingRef.current = true;
    setDownloading(true);
    const requestVersion = beginRequest();
    void (async () => {
      try {
        const response = (await fetchDownload())?.data;
        if (response?.ok === false) {
          applyIfCurrent(
            createUpdateFailureStatus(
              resolveRpcError(response, '下载更新失败，请稍后重试'),
              '下载更新失败，请稍后重试',
            ),
            requestVersion,
          );
          return;
        }
        await syncStatus('下载完成后未能读取更新状态，请重试');
      } catch (error) {
        applyIfCurrent(
          createThrownFailureStatus(error, '无法连接更新服务，请稍后重试'),
          requestVersion,
        );
      } finally {
        downloadingRef.current = false;
        setDownloading(false);
      }
    })();
  }, [applyIfCurrent, beginRequest, fetchDownload, syncStatus]);

  /** 打开重启确认 */
  const onRequestInstall = useCallback((): void => {
    if (!installingRef.current) setConfirmOpen(true);
  }, []);

  /** 取消重启确认（安装进行中不可关闭） */
  const onCancelInstall = useCallback((): void => {
    if (!installingRef.current) setConfirmOpen(false);
  }, []);

  /** 安装已下载更新并重启（在途禁用） */
  const onConfirmInstall = useCallback((): void => {
    if (installingRef.current) return;
    installingRef.current = true;
    setInstalling(true);
    const requestVersion = beginRequest();
    void (async () => {
      try {
        const response = (await fetchInstall())?.data;
        if (response?.ok === false) {
          setConfirmOpen(false);
          applyIfCurrent(
            createUpdateFailureStatus(
              resolveRpcError(response, '安装更新失败，请稍后重试'),
              '安装更新失败，请稍后重试',
            ),
            requestVersion,
          );
          installingRef.current = false;
          setInstalling(false);
        }
      } catch (error) {
        setConfirmOpen(false);
        applyIfCurrent(
          createThrownFailureStatus(error, '无法连接更新服务，请稍后重试'),
          requestVersion,
        );
        installingRef.current = false;
        setInstalling(false);
      }
    })();
  }, [applyIfCurrent, beginRequest, fetchInstall]);

  return {
    version,
    status,
    checking,
    downloading,
    installing,
    confirmOpen,
    onCheck,
    onDownload,
    onRequestInstall,
    onCancelInstall,
    onConfirmInstall,
  };
};
