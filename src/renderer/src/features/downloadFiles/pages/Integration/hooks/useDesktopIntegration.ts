import { t } from '../../../i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRequest } from '../../../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../../../../../main/utils/nodeServer/consts/router';
import type {
  DesktopIntegrationInstallResult,
  DesktopIntegrationStatus,
  DesktopIntegrationUninstallResult,
} from '../../../../../../../main/utils/downloadBridge/desktopIntegration/types';
import type {
  NativeHostBrowser,
  NativeHostExtensionIds,
} from '../../../../../../../main/utils/downloadBridge/nativeHost/types';
import {
  resolveInstallReason,
  resolveUninstallReason,
} from './desktopIntegrationMessages';
import { LOCAL_BRIDGE_HEADERS, readErrorText } from './integrationRequest';
import { parseNativeHostIds, type NativeHostIdForm } from './nativeHostIds';

/** 桌面集成安装请求体 */
interface DesktopIntegrationInstallBody {
  /** 需要安装原生主机的浏览器 */
  browsers: NativeHostBrowser[];
  /** 各浏览器扩展标识 */
  extensionIds: Partial<NativeHostExtensionIds>;
}

/**
 * Linux 桌面集成控制器
 * @param ids 原生主机扩展标识表单
 * @param onChanged 安装或卸载完成后的回调
 * @returns 状态与操作
 */
export const useDesktopIntegration = (
  ids: NativeHostIdForm,
  onChanged?: () => void,
) => {
  const [statusResult, fetchStatus] = useRequest<
    DesktopIntegrationStatus,
    null
  >(
    {
      url: NodeIPCServerUrl.DownloadBridgeDesktopIntegrationStatus,
      method: 'post',
      headers: LOCAL_BRIDGE_HEADERS,
      data: null,
    },
    { manual: true },
  );
  const [, installFetch] = useRequest<
    DesktopIntegrationInstallResult,
    DesktopIntegrationInstallBody
  >(
    {
      url: NodeIPCServerUrl.DownloadBridgeDesktopIntegrationInstall,
      method: 'post',
      headers: LOCAL_BRIDGE_HEADERS,
      data: { browsers: [], extensionIds: {} },
    },
    { manual: true },
  );
  const [, uninstallFetch] = useRequest<
    DesktopIntegrationUninstallResult,
    null
  >(
    {
      url: NodeIPCServerUrl.DownloadBridgeDesktopIntegrationUninstall,
      method: 'post',
      headers: LOCAL_BRIDGE_HEADERS,
      data: null,
    },
    { manual: true },
  );
  const [loading, setLoading] = useState(false);
  const [installLoading, setInstallLoading] = useState(false);
  const [uninstallLoading, setUninstallLoading] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(
    null,
  );
  const statusRef = useRef(fetchStatus);
  statusRef.current = fetchStatus;
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  /** 刷新桌面集成状态 */
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      await statusRef.current();
    } catch (error) {
      setMessage({ text: readErrorText(error), error: true });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** 安装桌面集成 */
  const install = useCallback(async () => {
    const extensionIds = {
      chrome: parseNativeHostIds(ids.chrome),
      edge: parseNativeHostIds(ids.edge),
      firefox: parseNativeHostIds(ids.firefox),
    };
    const browsers = (
      Object.keys(extensionIds) as NativeHostBrowser[]
    ).filter((browser) => extensionIds[browser].length > 0);
    setInstallLoading(true);
    setMessage(null);
    try {
      const response = await installFetch({
        data: { browsers, extensionIds },
      });
      const result = response.data;
      setMessage({
        text: result.ok
          ? t('Linux desktop integration installed')
          : resolveInstallReason(result.reason),
        error: !result.ok,
      });
      await statusRef.current();
      onChangedRef.current?.();
    } catch (error) {
      setMessage({ text: readErrorText(error), error: true });
    } finally {
      setInstallLoading(false);
    }
  }, [ids, installFetch]);

  /** 卸载桌面集成 */
  const uninstall = useCallback(async () => {
    setUninstallLoading(true);
    setMessage(null);
    try {
      const response = await uninstallFetch();
      const result = response.data;
      setMessage({
        text: result.ok
          ? t('Linux desktop integration removed')
          : resolveUninstallReason(result.reason),
        error: !result.ok,
      });
      await statusRef.current();
      onChangedRef.current?.();
    } catch (error) {
      setMessage({ text: readErrorText(error), error: true });
    } finally {
      setUninstallLoading(false);
    }
  }, [uninstallFetch]);

  return {
    status: statusResult.data ?? null,
    loading,
    installLoading,
    uninstallLoading,
    message,
    refresh: () => {
      void refresh();
    },
    install: () => {
      void install();
    },
    uninstall: () => {
      void uninstall();
    },
  };
};
