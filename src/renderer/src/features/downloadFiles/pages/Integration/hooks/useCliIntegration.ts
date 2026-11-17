import { t } from '../../../i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useMessage } from '../../../../../hooks/useMessage';
import type { DownloadCliIntegrationInfo } from '../../../../../../../main/utils/aria2/downloadCliIntegration';
import type { CliIntegrationAction } from '../types';
import {
  copyIntegrationText,
  fetchCliIntegrationInfo,
  openCliFolder,
  openExtensionFolder,
  openProtocolSettings,
} from './cliIntegration';
import { useCliIntegrationExtras } from './useCliIntegrationExtras';

/**
 * CLI 与系统协议集成控制器
 * @returns 集成状态与操作
 */
export const useCliIntegration = () => {
  const messageApi = useMessage();
  const [info, setInfo] = useState<DownloadCliIntegrationInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [pendingAction, setPendingAction] =
    useState<CliIntegrationAction | null>(null);
  const mountedRef = useRef(true);
  const messageRef = useRef(messageApi);
  messageRef.current = messageApi;

  /** 刷新集成信息 */
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const next = await fetchCliIntegrationInfo();
      if (mountedRef.current) {
        setInfo(next);
      }
    } catch {
      messageRef.current.error(t('Failed to load CLI information'));
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, []);

  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    mountedRef.current = true;
    void refreshRef.current();
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /** 执行打开类操作 */
  const runOpen = useCallback(
    async (
      action: CliIntegrationAction,
      runner: () => Promise<{ ok: boolean }>,
    ) => {
      setPendingAction(action);
      try {
        const result = await runner();
        if (!result.ok) {
          messageRef.current.error(t('Operation failed'));
        }
      } catch {
        messageRef.current.error(t('Operation failed'));
      } finally {
        if (mountedRef.current) {
          setPendingAction(null);
        }
      }
    },
    [],
  );

  /** 复制 CLI 命令 */
  const copyCliCommand = useCallback(async () => {
    const command = info?.cli.command;
    if (!command) {
      return;
    }
    setPendingAction('copy-cli');
    try {
      const ok = await copyIntegrationText(command);
      if (ok) {
        messageRef.current.success(t('Copied CLI command'));
      } else {
        messageRef.current.error(t('Operation failed'));
      }
    } finally {
      if (mountedRef.current) {
        setPendingAction(null);
      }
    }
  }, [info?.cli.command]);

  /** 复制扩展目录路径 */
  const copyExtensionPath = useCallback(async () => {
    const directory = info?.extension.directory;
    if (!directory) {
      return;
    }
    setPendingAction('copy-extension');
    try {
      const ok = await copyIntegrationText(directory);
      if (ok) {
        messageRef.current.success(t('Copied extension path'));
      } else {
        messageRef.current.error(t('Operation failed'));
      }
    } finally {
      if (mountedRef.current) {
        setPendingAction(null);
      }
    }
  }, [info?.extension.directory]);

  const extras = useCliIntegrationExtras({
    messageRef,
    mountedRef,
    refreshRef,
    setPendingAction,
  });

  /** 刷新集成信息并处理 loading */
  const handleRefresh = useCallback(async () => {
    setPendingAction('refresh');
    await refreshRef.current();
    if (mountedRef.current) {
      setPendingAction(null);
    }
  }, []);

  return {
    info,
    loading,
    pendingAction,
    refresh: () => {
      void handleRefresh();
    },
    copyCliCommand: () => {
      void copyCliCommand();
    },
    copyExtensionPath: () => {
      void copyExtensionPath();
    },
    openCliFolder: () => {
      void runOpen('open-cli', openCliFolder);
    },
    openExtensionFolder: () => {
      void runOpen('open-extension', openExtensionFolder);
    },
    openProtocolSettings: () => {
      void runOpen('open-protocols', openProtocolSettings);
    },
    ...extras,
  };
};
