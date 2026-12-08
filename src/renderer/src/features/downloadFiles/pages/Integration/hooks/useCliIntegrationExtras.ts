import { t } from '../../../i18n';
import { useCallback, type MutableRefObject } from 'react';
import type {
  BrowserRelayRpcRequest,
  BrowserRelayRpcResponse,
} from '../../../../../../../shared/ide/browserRelay';
import type { ExtensionInstallBrowser } from '../../../../../../../main/utils/downloadBridge/extensionInstall';
import { NodeIPCServerUrl } from '../../../../../../../main/utils/nodeServer/consts/router';
import { useRequest } from '../../../../../hooks/useRequest';
import type { CliIntegrationAction } from '../types';
import {
  copyIntegrationText,
  openExtensionStoreUrl,
  prepareExtensionManifest,
  repairProtocolRegistration,
  unregisterProtocolRegistration,
} from './cliIntegration';

/** 消息接口 */
interface ExtrasMessageApi {
  /** 成功提示 */
  success: (text: string) => void;
  /** 错误提示 */
  error: (text: string) => void;
}

/** CLI 扩展操作参数 */
export interface UseCliIntegrationExtrasOptions {
  /** 消息引用 */
  messageRef: MutableRefObject<ExtrasMessageApi>;
  /** 挂载状态引用 */
  mountedRef: MutableRefObject<boolean>;
  /** 刷新引用 */
  refreshRef: MutableRefObject<() => Promise<void>>;
  /** 设置进行中操作 */
  setPendingAction: (action: CliIntegrationAction | null) => void;
}

/** CLI 扩展操作 */
export interface CliIntegrationExtras {
  /** 安装或更新浏览器扩展 */
  installExtension: () => void;
  /** 准备标准清单 */
  prepareManifest: (browser: ExtensionInstallBrowser) => void;
  /** 复制扩展 ID */
  copyExtensionId: (extensionId: string) => void;
  /** 修复协议注册 */
  repairProtocols: () => void;
  /** 取消协议注册 */
  unregisterProtocols: () => void;
  /** 打开扩展商店 */
  openStore: (url: string) => void;
}

/**
 * CLI 扩展清单与协议操作
 * @param options 操作参数
 * @returns 操作集合
 */
export const useCliIntegrationExtras = (
  options: UseCliIntegrationExtrasOptions,
): CliIntegrationExtras => {
  const { messageRef, mountedRef, refreshRef, setPendingAction } = options;
  const [, installRelayFetch] = useRequest<
    BrowserRelayRpcResponse,
    BrowserRelayRpcRequest
  >(
    {
      url: NodeIPCServerUrl.IdeBrowserRelayRpc,
      method: 'post',
      data: { action: 'installV2' },
    },
    { manual: true },
  );

  /** 安装或更新浏览器扩展（与 IDE 外部调用共用 relay 安装逻辑） */
  const handleInstallExtension = useCallback(async () => {
    setPendingAction('install-extension');
    try {
      const response = await installRelayFetch({ data: { action: 'installV2' } });
      if (response.data.ok) {
        messageRef.current.success(t('Browser extension installed'));
        await refreshRef.current();
      } else {
        messageRef.current.error(
          response.data.error || t('Failed to install browser extension'),
        );
      }
    } catch {
      messageRef.current.error(t('Failed to install browser extension'));
    } finally {
      if (mountedRef.current) {
        setPendingAction(null);
      }
    }
  }, [installRelayFetch, messageRef, mountedRef, refreshRef, setPendingAction]);

  /** 准备标准扩展清单 */
  const handlePrepareManifest = useCallback(
    async (browser: ExtensionInstallBrowser) => {
      setPendingAction(
        browser === 'firefox' ? 'prepare-firefox' : 'prepare-chrome',
      );
      try {
        const result = await prepareExtensionManifest(browser);
        if (result?.ok && result.manifestPath) {
          messageRef.current.success(
            t('Standard manifest prepared at {0}', {
              '0': result.manifestPath,
            }),
          );
          await refreshRef.current();
        } else {
          messageRef.current.error(
            result?.reason || t('Failed to prepare extension manifest'),
          );
        }
      } catch {
        messageRef.current.error(t('Failed to prepare extension manifest'));
      } finally {
        if (mountedRef.current) {
          setPendingAction(null);
        }
      }
    },
    [messageRef, mountedRef, refreshRef, setPendingAction],
  );

  /** 复制扩展 ID */
  const handleCopyExtensionId = useCallback(
    async (extensionId: string) => {
      if (!extensionId) {
        return;
      }
      setPendingAction('copy-extension-id');
      try {
        const ok = await copyIntegrationText(extensionId);
        if (ok) {
          messageRef.current.success(t('Copied extension ID'));
        } else {
          messageRef.current.error(t('Operation failed'));
        }
      } finally {
        if (mountedRef.current) {
          setPendingAction(null);
        }
      }
    },
    [messageRef, mountedRef, setPendingAction],
  );

  /** 执行协议注册操作 */
  const runProtocolAction = useCallback(
    async (
      action: 'repair-protocols' | 'unregister-protocols',
      runner: () => Promise<{
        result: { ok: boolean; reason?: string };
      } | null>,
    ) => {
      setPendingAction(action);
      try {
        const response = await runner();
        if (!response) {
          messageRef.current.error(t('Protocol action failed'));
          return;
        }
        if (response.result.ok) {
          messageRef.current.success(
            action === 'repair-protocols'
              ? t('Protocol registration repaired')
              : t('Protocol registration removed'),
          );
        } else {
          messageRef.current.error(
            response.result.reason || t('Protocol action failed'),
          );
        }
        await refreshRef.current();
      } catch {
        messageRef.current.error(t('Protocol action failed'));
      } finally {
        if (mountedRef.current) {
          setPendingAction(null);
        }
      }
    },
    [messageRef, mountedRef, refreshRef, setPendingAction],
  );

  /** 打开扩展商店 */
  const openStore = useCallback(
    async (url: string) => {
      const ok = await openExtensionStoreUrl(url);
      if (!ok) {
        messageRef.current.error(t('Operation failed'));
      }
    },
    [messageRef],
  );

  return {
    installExtension: () => {
      void handleInstallExtension();
    },
    prepareManifest: (browser) => {
      void handlePrepareManifest(browser);
    },
    copyExtensionId: (extensionId) => {
      void handleCopyExtensionId(extensionId);
    },
    repairProtocols: () => {
      void runProtocolAction('repair-protocols', repairProtocolRegistration);
    },
    unregisterProtocols: () => {
      void runProtocolAction(
        'unregister-protocols',
        unregisterProtocolRegistration,
      );
    },
    openStore: (url) => {
      void openStore(url);
    },
  };
};
