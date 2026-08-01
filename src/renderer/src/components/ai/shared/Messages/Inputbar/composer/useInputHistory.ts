// info 输入历史管理 Hook
// info 管理输入历史记录（localStorage 持久化）、导航状态、保存/加载
// info 基于 Cherry Studio useInputHistory 设计迁移，适配 yuan-platform 存储层

import { useCallback, useRef, useState } from 'react';
import { Storage } from '../../../../../../utils/storage';
import type { ComposerSerializedDraft } from './types';
import type { InputHistoryDirection } from './inputHistoryNavigation';
import { getNextInputHistoryIndex } from './inputHistoryNavigation';

// info 输入历史最大条数
export const INPUT_HISTORY_LIMIT = 20;

// info localStorage 键名
const INPUT_HISTORY_KEY = 'composer.input_history';

// info 应用 draft 的来源
interface UseInputHistoryApplyOptions {
  source: 'history' | 'draft';
}

// info useInputHistory 参数
interface UseInputHistoryOptions {
  // info 应用 draft 的回调
  applyDraft: (draft: ComposerSerializedDraft, options: UseInputHistoryApplyOptions) => void;
}

// info 从 Storage 加载输入历史
function loadHistory(): string[] {
  try {
    const parsed: unknown = Storage.get(INPUT_HISTORY_KEY, null);
    if (!parsed) return [];
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

// info 持久化输入历史到 Storage
function persistHistory(history: string[]): void {
  try {
    Storage.set(INPUT_HISTORY_KEY, history);
  } catch {
    // info Storage 写入失败，静默忽略
  }
}

// info 输入历史管理 Hook
// info 提供：导航历史、重置索引、获取导航前 draft、保存历史
export function useInputHistory({ applyDraft }: UseInputHistoryOptions) {
  // info 当前历史索引（-1 表示不在历史模式）
  const [historyIndex, setHistoryIndex] = useState(-1);
  // info 进入历史模式前的 draft 快照（用于退出时恢复）
  const draftBeforeHistoryRef = useRef<ComposerSerializedDraft | null>(null);
  // info 导航时锁定的历史快照（防止导航过程中历史列表变化）
  const navigationHistoryRef = useRef<string[] | null>(null);
  // info 历史记录列表
  const [history, setHistory] = useState<string[]>(loadHistory);

  // info 应用指定索引的历史项
  const applyHistoryIndex = useCallback(
    (nextIndex: number) => {
      setHistoryIndex(nextIndex);
      if (nextIndex === -1) {
        applyDraft(draftBeforeHistoryRef.current ?? { text: '', tokens: [] }, { source: 'draft' });
        draftBeforeHistoryRef.current = null;
        navigationHistoryRef.current = null;
        return;
      }

      const activeHistory = navigationHistoryRef.current ?? history;
      const historyItem = activeHistory[nextIndex];
      if (!historyItem) {
        applyDraft(draftBeforeHistoryRef.current ?? { text: '', tokens: [] }, { source: 'draft' });
        draftBeforeHistoryRef.current = null;
        navigationHistoryRef.current = null;
        setHistoryIndex(-1);
        return;
      }

      applyDraft({ text: historyItem, tokens: [] }, { source: 'history' });
    },
    [applyDraft, history],
  );

  // info 导航输入历史
  const navigateHistory = useCallback(
    (direction: InputHistoryDirection, currentDraft: ComposerSerializedDraft) => {
      const activeHistory = navigationHistoryRef.current ?? history;
      const nextIndex = getNextInputHistoryIndex({
        currentIndex: historyIndex,
        direction,
        messagesLength: activeHistory.length,
      });

      if (nextIndex === historyIndex) {
        return historyIndex !== -1;
      }

      if (historyIndex === -1 && nextIndex !== -1) {
        draftBeforeHistoryRef.current = currentDraft;
        navigationHistoryRef.current = history;
      }
      applyHistoryIndex(nextIndex);
      return true;
    },
    [applyHistoryIndex, history, historyIndex],
  );

  // info 重置历史索引
  const resetHistoryIndex = useCallback(() => {
    setHistoryIndex(-1);
    draftBeforeHistoryRef.current = null;
    navigationHistoryRef.current = null;
  }, []);

  // info 获取导航前的 draft（消费者替换整个 composer 时需要）
  const takeDraftBeforeHistory = useCallback(() => {
    const draft = draftBeforeHistoryRef.current;
    setHistoryIndex(-1);
    draftBeforeHistoryRef.current = null;
    navigationHistoryRef.current = null;
    return draft;
  }, []);

  // info 保存文本到输入历史
  const saveHistory = useCallback(
    (content: string) => {
      const normalizedContent = content.trim();
      if (!normalizedContent) {
        return;
      }

      setHistory((prev) => {
        const next = [
          normalizedContent,
          ...prev.filter((item) => item !== normalizedContent),
        ].slice(0, INPUT_HISTORY_LIMIT);
        persistHistory(next);
        return next;
      });
    },
    [],
  );

  return {
    isInputHistoryActive: historyIndex !== -1,
    navigateHistory,
    resetHistoryIndex,
    takeDraftBeforeHistory,
    saveHistory,
  };
}