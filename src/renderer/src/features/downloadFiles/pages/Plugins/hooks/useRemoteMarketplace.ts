import { useCallback, useEffect, useState } from 'react';
import { t } from '../../../i18n';
import { useMessage } from '../../../../../hooks/useMessage';
import {
  useDownloadPluginMarketplaceSource,
  useDownloadPluginRemoteMarketplace,
  useInstallDownloadPluginRemote,
  useRefreshDownloadPluginRemoteMarketplace,
  useSaveDownloadPluginMarketplaceSource,
  useUpdateDownloadPluginRemote,
} from '../../../../../apis/aria2/plugins';
import type {
  MarketplaceChannel,
  RemoteMarketplaceItem,
  RemoteMarketplaceResult,
} from '../../../../../../../main/utils/downloadPlugins/marketplaceRemote/types';
import type {
  PluginConsentPreview,
  PluginGrantsMap,
} from '../../../../../../../main/utils/downloadPlugins/permissionTypes';

/** 待确认的远程安装 */
export interface PendingRemoteConsent {
  /** 操作类型 */
  action: 'install' | 'update';
  /** 目标条目 */
  item: RemoteMarketplaceItem;
  /** 权限差异预览 */
  preview: PluginConsentPreview;
}

/** 远程市场控制器 */
export interface RemoteMarketplaceController {
  /** 远程市场结果 */
  result?: RemoteMarketplaceResult;
  /** 是否加载中 */
  loading: boolean;
  /** 市场源地址 */
  sourceUrl: string;
  /** 订阅渠道 */
  channel: MarketplaceChannel;
  /** 更新市场源地址 */
  setSourceUrl: (value: string) => void;
  /** 更新订阅渠道 */
  setChannel: (value: MarketplaceChannel) => void;
  /** 是否保存中 */
  saving: boolean;
  /** 是否刷新中 */
  refreshing: boolean;
  /** 正在操作的插件标识 */
  busyId: string | null;
  /** 待确认的权限变更 */
  consent: PendingRemoteConsent | null;
  /** 保存市场源 */
  saveSource: () => Promise<void>;
  /** 刷新远程市场 */
  refresh: () => Promise<void>;
  /** 安装远程插件 */
  install: (item: RemoteMarketplaceItem) => Promise<void>;
  /** 更新远程插件 */
  update: (item: RemoteMarketplaceItem) => Promise<void>;
  /** 确认权限并继续 */
  confirmConsent: (grants: PluginGrantsMap) => Promise<void>;
  /** 取消权限确认 */
  cancelConsent: () => void;
}

/** 远程市场 Hook 参数 */
export interface UseRemoteMarketplaceOptions {
  /** 安装或更新成功后的回调 */
  onChanged?: () => void | Promise<void>;
}

/**
 * 管理远程市场状态与操作
 * @param options Hook 参数
 * @returns 远程市场控制器
 */
export const useRemoteMarketplace = (
  options: UseRemoteMarketplaceOptions = {},
): RemoteMarketplaceController => {
  const [sourceResult, refetchSource] = useDownloadPluginMarketplaceSource();
  const [remoteResult, refetchRemote] = useDownloadPluginRemoteMarketplace();
  const [, refreshRequest] = useRefreshDownloadPluginRemoteMarketplace();
  const [, saveSourceRequest] = useSaveDownloadPluginMarketplaceSource();
  const [, installRequest] = useInstallDownloadPluginRemote();
  const [, updateRequest] = useUpdateDownloadPluginRemote();
  const message = useMessage();
  const [sourceUrl, setSourceUrl] = useState('');
  const [channel, setChannel] = useState<MarketplaceChannel>('stable');
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [consent, setConsent] = useState<PendingRemoteConsent | null>(null);
  const onChanged = options.onChanged;

  /** 同步已保存的市场源 */
  useEffect(() => {
    const source = sourceResult.data?.source;
    setSourceUrl(source?.url ?? '');
    setChannel(source?.channel ?? 'stable');
  }, [sourceResult.data]);

  /** 保存市场源 */
  const saveSource = useCallback(async () => {
    const url = sourceUrl.trim();
    if (!/^https:\/\//i.test(url)) {
      message.error(t('Marketplace URL must use HTTPS'));
      return;
    }
    setSaving(true);
    try {
      await saveSourceRequest({ data: { url, channel } });
      await Promise.all([refetchSource(), refetchRemote()]);
      message.success(t('Marketplace source saved'));
    } catch (error) {
      message.error(
        (error as Error).message || t('Failed to save marketplace source'),
      );
    } finally {
      setSaving(false);
    }
  }, [
    channel,
    message,
    refetchRemote,
    refetchSource,
    saveSourceRequest,
    sourceUrl,
  ]);

  /** 刷新远程市场 */
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refreshRequest({ data: null });
      await refetchRemote();
      message.success(t('Remote marketplace refreshed'));
    } catch (error) {
      message.error(
        (error as Error).message || t('Failed to refresh remote marketplace'),
      );
    } finally {
      setRefreshing(false);
    }
  }, [message, refetchRemote, refreshRequest]);

  /** 执行安装或更新请求 */
  const execute = useCallback(
    async (
      action: 'install' | 'update',
      item: RemoteMarketplaceItem,
      grants?: PluginGrantsMap,
      confirm = false,
    ): Promise<void> => {
      setBusyId(item.id);
      try {
        const request = action === 'install' ? installRequest : updateRequest;
        const response = await request({
          data: { id: item.id, confirm, grants },
        });
        const data = response.data;
        if (data.status === 'consent-required') {
          setConsent({ action, item, preview: data.preview });
          return;
        }
        setConsent(null);
        await refetchRemote();
        await onChanged?.();
        message.success(
          action === 'install'
            ? t('Plugin installed from remote marketplace')
            : t('Plugin updated from remote marketplace'),
        );
      } catch (error) {
        message.error(
          (error as Error).message ||
            (action === 'install'
              ? t('Failed to install remote plugin')
              : t('Failed to update remote plugin')),
        );
      } finally {
        setBusyId(null);
      }
    },
    [installRequest, message, onChanged, refetchRemote, updateRequest],
  );

  /** 安装远程插件 */
  const install = useCallback(
    (item: RemoteMarketplaceItem) => execute('install', item),
    [execute],
  );

  /** 更新远程插件 */
  const update = useCallback(
    (item: RemoteMarketplaceItem) => execute('update', item),
    [execute],
  );

  /** 确认权限差异并继续 */
  const confirmConsent = useCallback(
    async (grants: PluginGrantsMap) => {
      if (!consent) {
        return;
      }
      await execute(consent.action, consent.item, grants, true);
    },
    [consent, execute],
  );

  /** 取消权限确认 */
  const cancelConsent = useCallback(() => {
    setConsent(null);
  }, []);

  return {
    result: remoteResult.data,
    loading: remoteResult.loading,
    sourceUrl,
    channel,
    setSourceUrl,
    setChannel,
    saving,
    refreshing,
    busyId,
    consent,
    saveSource,
    refresh,
    install,
    update,
    confirmConsent,
    cancelConsent,
  };
};
