// info 本地模型整合包状态与导入/清除动作
// info 目录选择走系统文件选择器，导入/清除后刷新模型状态

import { useCallback, useEffect, useRef, useState } from 'react';
import { message } from 'antd';
import type {
  LocalModelPackClearResult,
  LocalModelPackStatus,
} from '../../../../../../../../../shared/ide/localModelPack';
import { useYunaWindowPick } from '../../../apis/filee';
import type { TFunction } from '../../../i18n/types';
import { resolveLocalModelPackError } from './localModelPackError';
import {
  useLocalModelPackClear,
  useLocalModelPackImport,
  useLocalModelPackStatus,
} from './localModelsApi';

/** 整合包控制器 */
export interface LocalModelPackController {
  /** 当前状态 */
  status: LocalModelPackStatus | null;
  /** 首次查询中 */
  loading: boolean;
  /** 导入中 */
  importing: boolean;
  /** 清除中 */
  clearing: boolean;
  /** 重新查询状态 */
  refresh: () => Promise<void>;
  /** 选择目录并导入 */
  importPack: () => Promise<boolean>;
  /** 清除整合包 */
  clearPack: () => Promise<LocalModelPackClearResult | null>;
}

/** 整合包 Hook 入参 */
export interface LocalModelPackInput {
  /** 翻译函数 */
  t: TFunction;
  /** 状态变化后刷新模型状态 */
  onChanged: () => Promise<void>;
}

/** 整合包状态 Hook */
export function useLocalModelPack(input: LocalModelPackInput): LocalModelPackController {
  const { t, onChanged } = input;
  const [status, setStatus] = useState<LocalModelPackStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [, requestStatus] = useLocalModelPackStatus();
  const [, requestImport] = useLocalModelPackImport();
  const [, requestClear] = useLocalModelPackClear();
  const [, pickDirectory] = useYunaWindowPick();
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  /** 查询状态 */
  const refresh = useCallback(async (): Promise<void> => {
    try {
      const result = await requestStatus({ data: {} });
      if (result?.data) setStatus(result.data);
    } catch {
      // info 查询失败保持上次状态
    }
  }, [requestStatus]);

  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  /** 首次查询 */
  useEffect(() => {
    let alive = true;
    void refreshRef
      .current()
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  /** 选择目录并导入 */
  const importPack = useCallback(async (): Promise<boolean> => {
    const picked = await pickDirectory({
      data: {
        mode: 'open',
        kind: 'directory',
        title: t('settings.localModels.pack.pickTitle'),
      },
    });
    const dir = picked.data?.path;
    if (!picked.data?.ok || !dir) return false;
    setImporting(true);
    try {
      const result = await requestImport({ data: { dir } });
      if (!result?.data?.ok) {
        const reason =
          resolveLocalModelPackError(result?.data?.status.error, t) ??
          result?.data?.status.error;
        message.error(
          reason
            ? t('settings.localModels.pack.importFailedWithReason', { reason })
            : t('settings.localModels.pack.importFailed'),
        );
        return false;
      }
      setStatus(result.data.status);
      message.success(t('settings.localModels.pack.importSuccess'));
      await onChangedRef.current().catch(() => undefined);
      await refreshRef.current().catch(() => undefined);
      return true;
    } catch {
      message.error(t('settings.localModels.pack.importFailed'));
      return false;
    } finally {
      setImporting(false);
    }
  }, [pickDirectory, requestImport, t]);

  /** 清除整合包 */
  const clearPack = useCallback(async (): Promise<LocalModelPackClearResult | null> => {
    setClearing(true);
    try {
      const result = await requestClear({ data: {} });
      if (!result?.data?.ok) {
        message.error(t('settings.localModels.pack.clearFailed'));
        return null;
      }
      setStatus(null);
      await refreshRef.current().catch(() => undefined);
      await onChangedRef.current().catch(() => undefined);
      return result.data;
    } catch {
      message.error(t('settings.localModels.pack.clearFailed'));
      return null;
    } finally {
      setClearing(false);
    }
  }, [requestClear, t]);

  return { status, loading, importing, clearing, refresh, importPack, clearPack };
}
