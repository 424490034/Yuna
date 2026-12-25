// info 召回/回写设置数据 hook：读取设置并在保存后回显归一结果
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  useKnowledgeSettings,
  type KnowledgeSettingsPatch,
  type KnowledgeSettingsView,
} from '../../../../apis/knowledgeSettings';

// info 默认设置视图（加载前占位）
const EMPTY_SETTINGS: KnowledgeSettingsView = {
  recall: { autoRecallLimit: 3, autoRecallMinScore: 0.2, recallMaxChars: 5000 },
  writeback: { writebackPolicy: 'conservative', writebackModelMode: 'base-first' },
};

// info hook 入参
export interface UseRecallSettingsAdminParams {
  /** 弹窗是否打开 */
  open: boolean;
}

// info hook 返回值
export interface RecallSettingsController {
  settings: KnowledgeSettingsView;
  loading: boolean;
  savingRecall: boolean;
  savingWriteback: boolean;
  refresh: () => Promise<void>;
  saveRecall: (patch: KnowledgeSettingsPatch) => Promise<void>;
  saveWriteback: (patch: KnowledgeSettingsPatch) => Promise<void>;
}

/** 知识库设置数据 Hook */
export function useRecallSettingsAdmin(
  params: UseRecallSettingsAdminParams,
): RecallSettingsController {
  const { open } = params;
  const [settings, setSettings] = useState<KnowledgeSettingsView>(EMPTY_SETTINGS);
  const [loading, setLoading] = useState(false);
  const [savingRecall, setSavingRecall] = useState(false);
  const [savingWriteback, setSavingWriteback] = useState(false);
  const [, fetchSettings] = useKnowledgeSettings();
  const fetchRef = useRef(fetchSettings);
  fetchRef.current = fetchSettings;

  /** 读取当前设置 */
  const refresh = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const resp = await fetchRef.current({ data: {} });
      if (resp?.data) {
        setSettings(resp.data);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  /** 打开时加载设置 */
  useEffect(() => {
    if (open) {
      void refresh().catch(() => undefined);
    }
  }, [open, refresh]);

  // info 通用保存流程（区分召回/回写按钮 loading）
  const savePatch = useCallback(
    async (patch: KnowledgeSettingsPatch, kind: 'recall' | 'writeback'): Promise<void> => {
      if (kind === 'recall') {
        setSavingRecall(true);
      } else {
        setSavingWriteback(true);
      }
      try {
        const resp = await fetchRef.current({ data: { settings: patch } });
        if (resp?.data) {
          setSettings(resp.data);
        }
      } finally {
        if (kind === 'recall') {
          setSavingRecall(false);
        } else {
          setSavingWriteback(false);
        }
      }
    },
    [],
  );

  /** 保存召回参数 */
  const saveRecall = useCallback(
    async (patch: KnowledgeSettingsPatch): Promise<void> => {
      await savePatch(patch, 'recall');
    },
    [savePatch],
  );

  /** 保存回写策略 */
  const saveWriteback = useCallback(
    async (patch: KnowledgeSettingsPatch): Promise<void> => {
      await savePatch(patch, 'writeback');
    },
    [savePatch],
  );

  return { settings, loading, savingRecall, savingWriteback, refresh, saveRecall, saveWriteback };
}
