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

/** 扩展标识表单 */
export interface NativeHostIdForm {
  /** Chrome 扩展标识 */
  chrome: string;
  /** Edge 扩展标识 */
  edge: string;
  /** Firefox 扩展标识 */
  firefox: string;
}

/** 空表单 */
const EMPTY_FORM: NativeHostIdForm = { chrome: '', edge: '', firefox: '' };

/**
 * 从可信客户端提取扩展标识
 * @param clients 可信客户端
 * @returns 表单值
 */
const detectExtensionIds = (clients: TrustedClientInfo[]): NativeHostIdForm => {
  const result: NativeHostIdForm = { ...EMPTY_FORM };
  clients.forEach((client) => {
    const browser: NativeHostBrowser =
      client.browser === 'edge'
        ? 'edge'
        : client.browser === 'firefox'
          ? 'firefox'
          : 'chrome';
    const current = result[browser] ? result[browser].split(', ') : [];
    if (!current.includes(client.extensionId)) {
      current.push(client.extensionId);
    }
    result[browser] = current.filter(Boolean).join(', ');
  });
  return result;
};

/**
 * 解析标识文本
 * @param value 原始文本
 * @returns 标识列表
 */
const parseIds = (value: string): string[] =>
  value
    .split(/[\s,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);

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
  const [ids, setIds] = useState<NativeHostIdForm>({ ...EMPTY_FORM });
  const [loading, setLoading] = useState(false);
  const [installLoading, setInstallLoading] = useState(false);
  const [uninstallLoading, setUninstallLoading] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(
    null,
  );
  const statusRef = useRef(fetchStatus);
  statusRef.current = fetchStatus;
  const detected = useMemo(() => detectExtensionIds(clients), [clients]);
  const statusIds = useMemo<NativeHostIdForm>(() => {
    const status = statusResult.data;
    return status
      ? {
          chrome: status.extensionIds.chrome.join(', '),
          edge: status.extensionIds.edge.join(', '),
          firefox: status.extensionIds.firefox.join(', '),
        }
      : EMPTY_FORM;
  }, [statusResult.data]);

  useEffect(() => {
    setIds((current) => ({
      chrome: current.chrome || detected.chrome || statusIds.chrome,
      edge: current.edge || detected.edge || statusIds.edge,
      firefox: current.firefox || detected.firefox || statusIds.firefox,
    }));
  }, [detected, statusIds]);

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

  /** 安装原生主机 */
  const install = useCallback(async () => {
    const extensionIds = {
      chrome: parseIds(ids.chrome),
      edge: parseIds(ids.edge),
      firefox: parseIds(ids.firefox),
    };
    const browsers = (
      Object.keys(extensionIds) as NativeHostBrowser[]
    ).filter((browser) => extensionIds[browser].length > 0);
    if (browsers.length === 0) {
      setMessage({ text: t('Enter at least one extension ID'), error: true });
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
  }, [ids, installFetch]);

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
  };
};
