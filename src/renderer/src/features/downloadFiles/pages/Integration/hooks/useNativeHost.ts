import { t } from '../../../i18n';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRequest } from '../../../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../../../../../main/utils/nodeServer/consts/router';
import type {
  NativeHostBrowser,
  NativeHostExtensionIds,
  NativeHostInstallResult,
  NativeHostStatus,
  NativeHostUninstallResult,
} from '../../../../../../../main/utils/downloadBridge/nativeHost/types';
import type { TrustedClientInfo } from '../../../../../../../main/utils/downloadBridge/types';
import { LOCAL_BRIDGE_HEADERS, readErrorText } from './integrationRequest';
import {
  detectExtensionIds,
  EMPTY_NATIVE_HOST_FORM,
  findNativeHostIdMismatches,
  parseNativeHostIds,
  resolveNativeHostIdForm,
  type NativeHostIdForm,
} from './nativeHostIds';

export type { NativeHostIdForm } from './nativeHostIds';

/** 安装请求体 */
export interface NativeHostInstallBody {
  /** 需要安装的浏览器 */
  browsers: NativeHostBrowser[];
  /** 各浏览器扩展标识 */
  extensionIds: Partial<NativeHostExtensionIds>;
}

/** 卸载请求体 */
export interface NativeHostUninstallBody {
  /** 需要卸载的浏览器 */
  browsers: NativeHostBrowser[];
}

/**
 * 原生消息主机集成控制器
 * @param clients 可信客户端
 * @returns 状态与操作
 */
export const useNativeHost = (clients: TrustedClientInfo[]) => {
  const [statusResult, fetchStatus] = useRequest<NativeHostStatus, null>(
    {
      url: NodeIPCServerUrl.DownloadBridgeNativeHostStatus,
      method: 'post',
      headers: LOCAL_BRIDGE_HEADERS,
      data: null,
    },
    { manual: true },
  );
  const [, installFetch] = useRequest<
    NativeHostInstallResult,
    NativeHostInstallBody
  >(
    {
      url: NodeIPCServerUrl.DownloadBridgeNativeHostInstall,
      method: 'post',
      headers: LOCAL_BRIDGE_HEADERS,
      data: { browsers: [], extensionIds: {} },
    },
    { manual: true },
  );
  const [, uninstallFetch] = useRequest<
    NativeHostUninstallResult,
    NativeHostUninstallBody
  >(
    {
      url: NodeIPCServerUrl.DownloadBridgeNativeHostUninstall,
      method: 'post',
      headers: LOCAL_BRIDGE_HEADERS,
      data: { browsers: [] },
    },
    { manual: true },
  );
  const [ids, setIds] = useState<NativeHostIdForm>({ ...EMPTY_NATIVE_HOST_FORM });
  const [loading, setLoading] = useState(false);
  const [installLoading, setInstallLoading] = useState(false);
  const [uninstallLoading, setUninstallLoading] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(
    null,
  );
  const statusRef = useRef(fetchStatus);
  statusRef.current = fetchStatus;
  const detected = useMemo(() => detectExtensionIds(clients), [clients]);
  const fixedIds = statusResult.data?.fixedExtensionIds ?? null;
  const statusIds = useMemo<NativeHostIdForm>(() => {
    const status = statusResult.data;
    return status
      ? {
          chrome: status.extensionIds.chrome.join(', '),
          edge: status.extensionIds.edge.join(', '),
          firefox: status.extensionIds.firefox.join(', '),
        }
      : EMPTY_NATIVE_HOST_FORM;
  }, [statusResult.data]);

  useEffect(() => {
    setIds((current) =>
      resolveNativeHostIdForm({
        current,
        detected,
        installed: statusIds,
        fixed: fixedIds,
      }),
    );
  }, [detected, fixedIds, statusIds]);

  /** 刷新原生主机状态 */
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

  /** 更新单个浏览器标识 */
  const setBrowserIds = useCallback(
    (browser: NativeHostBrowser, value: string) => {
      setIds((current) => ({ ...current, [browser]: value }));
    },
    [],
  );

  /** 将已连接扩展 ID 填入原生主机表单 */
  const applyDetectedIds = useCallback(() => {
    const hasDetected = Boolean(
      detected.chrome || detected.edge || detected.firefox,
    );
    if (!hasDetected) {
      setMessage({
        text: t('No connected extension IDs to fill'),
        error: true,
      });
      return;
    }
    setIds((current) => ({
      chrome: detected.chrome || current.chrome,
      edge: detected.edge || current.edge,
      firefox: detected.firefox || current.firefox,
    }));
    setMessage({ text: t('Native host IDs filled'), error: false });
  }, [detected]);

  /** 安装原生主机 */
  const install = useCallback(async () => {
    const extensionIds = {
      chrome: parseNativeHostIds(ids.chrome),
      edge: parseNativeHostIds(ids.edge),
      firefox: parseNativeHostIds(ids.firefox),
    };
    const browsers = (
      Object.keys(extensionIds) as NativeHostBrowser[]
    ).filter((browser) => extensionIds[browser].length > 0);
    if (browsers.length === 0) {
      setMessage({ text: t('Enter at least one extension ID'), error: true });
      return;
    }
    const mismatches = findNativeHostIdMismatches(extensionIds, fixedIds);
    if (mismatches.length > 0) {
      setMessage({
        text: t('Extension ID does not match the packaged fixed ID: {0}', {
          0: mismatches.join(', '),
        }),
        error: true,
      });
      return;
    }
    setInstallLoading(true);
    setMessage(null);
    try {
      const response = await installFetch({ data: { browsers, extensionIds } });
      const result = response.data;
      if (result.ok) {
        setMessage({
          text: t('Native host installed for {0}', {
            0: result.installed.join(', '),
          }),
          error: false,
        });
      } else {
        setMessage({
          text: result.reason ?? t('Native host installation failed'),
          error: true,
        });
      }
      await statusRef.current();
    } catch (error) {
      setMessage({ text: readErrorText(error), error: true });
    } finally {
      setInstallLoading(false);
    }
  }, [fixedIds, ids, installFetch]);

  /** 卸载原生主机 */
  const uninstall = useCallback(async () => {
    const status = statusResult.data;
    const browsers = status
      ? status.browsers
          .filter((item) => item.registered)
          .map((item) => item.browser)
      : (['chrome', 'edge', 'firefox'] as NativeHostBrowser[]);
    setUninstallLoading(true);
    setMessage(null);
    try {
      const response = await uninstallFetch({ data: { browsers } });
      setMessage({
        text: t('Native host registration removed'),
        error: !response.data.ok,
      });
      await statusRef.current();
    } catch (error) {
      setMessage({ text: readErrorText(error), error: true });
    } finally {
      setUninstallLoading(false);
    }
  }, [statusResult.data, uninstallFetch]);

  return {
    status: statusResult.data ?? null,
    ids,
    setBrowserIds,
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
    applyDetectedIds,
  };
};
