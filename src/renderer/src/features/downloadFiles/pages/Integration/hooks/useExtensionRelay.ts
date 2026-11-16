import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BrowserRelayRpcRequest,
  BrowserRelayRpcResponse,
  BrowserRelayStatus,
} from '../../../../../../../shared/ide/browserRelay';
import { NodeIPCServerUrl } from '../../../../../consts/request';
import { useRequest } from '../../../../../hooks/useRequest';
import { useMessage } from '../../../../../hooks/useMessage';
import { t } from '../../../i18n';
import { copyIntegrationText } from './cliIntegration';

/** 扩展 Relay 操作 */
export type ExtensionRelayAction =
  | 'install'
  | 'openFolder'
  | 'openExtensions';

/** 扩展 Relay 控制器 */
export interface ExtensionRelayController {
  /** 最新状态 */
  status: BrowserRelayStatus | null;
  /** 进行中的操作 */
  busy: ExtensionRelayAction | 'refresh' | 'copy' | null;
  /** 错误信息 */
  error: string;
  /** 安装/更新扩展 */
  install: () => void;
  /** 打开已安装扩展目录 */
  openFolder: () => void;
  /** 打开浏览器扩展管理页 */
  openExtensions: () => void;
  /** 刷新状态 */
  refresh: () => void;
  /** 复制已安装扩展路径 */
  copyPath: () => void;
}

/**
 * 复用 IDE Browser Relay 的扩展安装与状态：
 * 下载中心与「设置 → 外部调用 → 浏览器」指向同一份 userData 扩展目录
 * @returns 扩展 Relay 控制器
 */
export const useExtensionRelay = (): ExtensionRelayController => {
  const messageApi = useMessage();
  const [, relayFetch] = useRequest<
    BrowserRelayRpcResponse,
    BrowserRelayRpcRequest
  >(
    {
      url: NodeIPCServerUrl.IdeBrowserRelayRpc,
      method: 'post',
    },
    { manual: true },
  );
  const [status, setStatus] = useState<BrowserRelayStatus | null>(null);
  const [busy, setBusy] = useState<ExtensionRelayController['busy']>(null);
  const [error, setError] = useState('');
  const mountedRef = useRef(true);
  const relayRef = useRef(relayFetch);
  relayRef.current = relayFetch;
  const messageRef = useRef(messageApi);
  messageRef.current = messageApi;

  /** 调用 Relay RPC 并刷新状态 */
  const run = useCallback(
    async (action: ExtensionRelayAction | 'status') => {
      setBusy(action === 'status' ? 'refresh' : action);
      setError('');
      try {
        const response = await relayRef.current({ data: { action } });
        const payload = response.data;
        if (mountedRef.current) {
          setStatus(payload.status ?? null);
        }
        if (!payload.ok) {
          const text =
            payload.error === 'default-browser-unsupported'
              ? t('Default browser does not support extension management')
              : payload.error === 'open-folder-failed'
                ? t('Failed to open extension folder')
                : t('Extension operation failed');
          if (mountedRef.current) {
            setError(text);
          }
          messageRef.current.error(text);
          return;
        }
        if (action === 'install') {
          messageRef.current.success(t('Extension installed'));
        }
      } catch (caught) {
        const text = caught instanceof Error ? caught.message : String(caught);
        if (mountedRef.current) {
          setError(text);
        }
        messageRef.current.error(text);
      } finally {
        if (mountedRef.current) {
          setBusy(null);
        }
      }
    },
    [],
  );

  // 首次挂载读取状态
  useEffect(() => {
    mountedRef.current = true;
    void run('status');
    return () => {
      mountedRef.current = false;
    };
  }, [run]);

  /** 复制已安装扩展路径 */
  const copyPath = useCallback(async () => {
    const directory = status?.extension.dir;
    if (!directory) {
      return;
    }
    setBusy('copy');
    try {
      const ok = await copyIntegrationText(directory);
      if (ok) {
        messageRef.current.success(t('Copied extension path'));
      } else {
        messageRef.current.error(t('Operation failed'));
      }
    } finally {
      if (mountedRef.current) {
        setBusy(null);
      }
    }
  }, [status?.extension.dir]);

  return {
    status,
    busy,
    error,
    install: () => {
      void run('install');
    },
    openFolder: () => {
      void run('openFolder');
    },
    openExtensions: () => {
      void run('openExtensions');
    },
    refresh: () => {
      void run('status');
    },
    copyPath: () => {
      void copyPath();
    },
  };
};
