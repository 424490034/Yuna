/**
 * Reverse Engineering 会话管理 hook：列表、打开 / 删除 / 导出与新建草稿。
 */
import { useCallback, useEffect, useState, useRef } from 'react';
import { cloneFirstMessage, type ReClone, type ReOverview, type ReSession, type ReSessionSummary } from '../../../../../../../shared/localLlm/re';
import { LOCAL_LLM_UNAVAILABLE_MESSAGE } from '../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../apis/localLlmApi';
import type { ReCreateDraft } from '../components/re/ReCreateDialog';
import type { RePracticeTask } from '../../../../../../../shared/localLlm/rePractice';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// hook 依赖
interface ReSessionsDeps {
  // 新建克隆会话时预填输入框
  onCloneInput: (text: string) => void;
  // 会话变更（打开 / 新建 / 删除后）
  onSessionChange: (session: ReSession | null) => void;
}

// 默认新建草稿
const EMPTY_DRAFT: ReCreateDraft = {
  title: '',
  cloneOn: false,
  cloneTarget: '',
  cloneScope: 'pieces',
  cloneOut: '',
  cloneLang: '',
  cloneDetails: '',
};

// 会话管理状态与动作
export function useReSessions(deps: ReSessionsDeps) {
  const { onCloneInput, onSessionChange } = deps;
  // 本地模型窗口翻译函数
  const t = useLocalLlmT();
  // 会话列表
  const [sessions, setSessions] = useState<ReSessionSummary[]>([]);
  // RE 总览
  const [overview, setOverview] = useState<ReOverview | null>(null);
  // 可用工具数量
  const [toolCount, setToolCount] = useState<number | null>(null);
  // 错误
  const [error, setError] = useState<string | null>(null);
  // 打开会话中
  const [opening, setOpening] = useState(false);
  // 导出轨迹中
  const [exporting, setExporting] = useState(false);
  // 导出提示
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  // 新建窗口开关
  const [creating, setCreating] = useState(false);
  // 创建请求发送中
  const [submitting, setSubmitting] = useState(false);
  // 新建草稿
  const [draft, setDraft] = useState<ReCreateDraft>(EMPTY_DRAFT);

  // 读取会话列表与工具
  const refresh = useCallback(async () => {
    try {
      setSessions(await localLlmApi.reSessions());
      setOverview(await localLlmApi.reOverview());
    } catch {
      setError(t(`llm.${LOCAL_LLM_UNAVAILABLE_MESSAGE}`));
    }
    try {
      setToolCount((await localLlmApi.reTools()).length);
    } catch {
      setToolCount(null);
    }
  }, [t]);

  // 首次挂载读取
  useEffect(() => {
    void refresh();
  }, [refresh]);

  // 合并草稿片段
  const patchCreate = useCallback((patch: Partial<ReCreateDraft>) => {
    setDraft((previous) => ({ ...previous, ...patch }));
  }, []);

  // 打开会话
  const open = useCallback(
    async (id: string) => {
      if (opening) return;
      setOpening(true);
      try {
        onSessionChange(await localLlmApi.reSessionGet(id));
        setError(null);
      } catch {
        setError(t(`llm.${LOCAL_LLM_UNAVAILABLE_MESSAGE}`));
      } finally {
        setOpening(false);
      }
    },
    [onSessionChange, opening, t],
  );

  // 新建会话（可选先克隆目标）
  const create = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const clone: ReClone | null =
        draft.cloneOn && draft.cloneOut.trim()
          ? {
              scope: draft.cloneScope,
              details: draft.cloneDetails,
              language: draft.cloneLang,
              outputDir: draft.cloneOut.trim(),
            }
          : null;
      let created = await localLlmApi.reSessionCreate(
        draft.title.trim() || (clone ? t('llm.新的克隆会话') : t('llm.新的逆向会话')),
        undefined,
        clone,
      );
      if (clone && draft.cloneTarget.trim()) {
        const updated = await localLlmApi
          .reSessionUpdate(created.id, { target: draft.cloneTarget.trim() })
          .catch(() => null);
        if (updated) created = updated;
        onCloneInput(cloneFirstMessage(clone, draft.cloneTarget.trim()));
      }
      setCreating(false);
      setDraft(EMPTY_DRAFT);
      onSessionChange(created);
      await refresh();
    } catch {
      setError(t(`llm.${LOCAL_LLM_UNAVAILABLE_MESSAGE}`));
    } finally {
      setSubmitting(false);
    }
  }, [draft, onCloneInput, onSessionChange, refresh, submitting, t]);

  // 删除会话
  const remove = useCallback(
    async (id: string) => {
      try {
        await localLlmApi.reSessionDelete(id);
        onSessionChange(null);
        await refresh();
      } catch {
        setError(t(`llm.${LOCAL_LLM_UNAVAILABLE_MESSAGE}`));
      }
    },
    [onSessionChange, refresh, t],
  );

  // 从练习任务开始会话
  const startingTaskRef = useRef(false);
  const startTask = useCallback(
    async (task: RePracticeTask, target: string) => {
      if (startingTaskRef.current) return false;
      startingTaskRef.current = true;
      try {
        const created = await localLlmApi.reSessionCreate(task.id);
        const updated = await localLlmApi.reSessionUpdate(created.id, {
          target,
          goal: task.prompt,
        });
        onSessionChange(updated ?? created);
        await refresh();
        return true;
      } catch {
        setError(t(`llm.${LOCAL_LLM_UNAVAILABLE_MESSAGE}`));
        return false;
      } finally {
        startingTaskRef.current = false;
      }
    },
    [onSessionChange, refresh, t],
  );

  // 导出轨迹
  const exportTraces = useCallback(async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const result = await localLlmApi.reTracesExport();
      setExportMessage(
        t('llm.已导出 {{p0}} 个会话到 {{p1}}', { p0: result.count, p1: result.path }),
      );
    } catch {
      setError(t(`llm.${LOCAL_LLM_UNAVAILABLE_MESSAGE}`));
    } finally {
      setExporting(false);
    }
  }, [exporting, t]);

  return {
    sessions,
    overview,
    toolCount,
    error,
    setError,
    opening,
    exporting,
    exportMessage,
    creating,
    setCreating,
    submitting,
    draft,
    patchCreate,
    refresh,
    open,
    create,
    remove,
    startTask,
    exportTraces,
  };
}
