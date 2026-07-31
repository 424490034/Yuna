/**
 * OpenClaw CLI 环境检测 Hook
 * 负责检测和管理 OpenClaw CLI 环境状态
 */
import { useState, useEffect, useCallback } from 'react';
import { IpcMainKey } from '../../../../../main/consts';
import type { OpenClawEnvStatus } from '../types/cli-terminal';

/** Hook 返回值 */
interface UseEnvDetectionReturn {
  /** 环境状态 */
  envStatus: OpenClawEnvStatus;
  /** 是否正在检测 */
  isChecking: boolean;
  /** 刷新检测 */
  refresh: () => Promise<void>;
}

/** 环境检测缓存时间 (5分钟) */
const CACHE_DURATION = 5 * 60 * 1000;

/** 默认环境状态 */
const DEFAULT_ENV_STATUS: OpenClawEnvStatus = {
  available: false,
  cliPath: null,
  version: null,
  checkedAt: 0,
};

/**
 * OpenClaw 环境检测 Hook
 */
export function useEnvDetection(): UseEnvDetectionReturn {
  const [envStatus, setEnvStatus] =
    useState<OpenClawEnvStatus>(DEFAULT_ENV_STATUS);
  const [isChecking, setIsChecking] = useState(false);

  /** 检测环境 */
  const checkEnv = useCallback(async () => {
    setIsChecking(true);
    try {
      const status = await window.electron?.ipcRenderer.invokeMessage(
        IpcMainKey.OpenClawCliDetect,
        [],
      );
      setEnvStatus(status);
    } catch (error) {
      setEnvStatus({
        available: false,
        cliPath: null,
        version: null,
        error: `检测失败: ${error instanceof Error ? error.message : String(error)}`,
        checkedAt: Date.now(),
      });
    } finally {
      setIsChecking(false);
    }
  }, []);

  /** 刷新检测 */
  const refresh = useCallback(async () => {
    await checkEnv();
  }, [checkEnv]);

  /** 初始化时检测 */
  useEffect(() => {
    const now = Date.now();
    const shouldCheck = now - envStatus.checkedAt > CACHE_DURATION;
    if (shouldCheck) {
      checkEnv();
    }
  }, [checkEnv, envStatus.checkedAt]);

  return { envStatus, isChecking, refresh };
}
