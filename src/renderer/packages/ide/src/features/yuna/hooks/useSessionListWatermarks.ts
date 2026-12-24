/**
 * 会话列表水位线状态：按项目保存展开量，自动关注只升不降，折叠或卸载后重置。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ThreadInfo } from '../../../../../agent-chat/src/types/threadTypes';
import {
  SESSION_WATERMARK_BASE,
  baselineSessionWatermark,
  nextSessionWatermark,
  sliceSessionRowsByWatermark,
} from '../utils/sessionListWatermark';

/** 一个项目的原始会话序列及折叠状态。 */
export interface SessionWatermarkGroup {
  /** 项目身份键或编辑器入口的固定键 */
  readonly key: string;
  /** 已按归档筛选与搜索过滤的完整会话序列 */
  readonly sessions: readonly ThreadInfo[];
  /** 项目是否折叠；折叠时清掉该项目的展开与自动抬升 */
  readonly collapsed?: boolean;
}

/** 水位线 Hook 入参。 */
export interface SessionListWatermarksInput {
  /** 待计算的项目列表 */
  readonly groups: readonly SessionWatermarkGroup[];
  /** 当前打开的会话 id */
  readonly currentId: string | null;
  /** 正在运行、未读、等待处理等需要自动露出的会话 id */
  readonly attentionIds: ReadonlySet<string>;
  /** 搜索态下不折叠，清掉未持久化的展开量 */
  readonly disabled?: boolean;
}

/** 每个项目的水位线派生结果。 */
export interface SessionListWatermarks {
  /** 该项目当前可见的会话行 */
  visibleFor(key: string): readonly ThreadInfo[];
  /** 该项目仍隐藏的数量 */
  hiddenCountFor(key: string): number;
  /** 该项目是否已经全部显示 */
  expandedFor(key: string): boolean;
  /** 该项目是否需要显示水位线按钮 */
  canToggle(key: string): boolean;
  /** 展开一批；已全部显示时收起并回到自动基线 */
  toggle(key: string): void;
}

/** 空项目会话序列的稳定引用。 */
const EMPTY_ROWS: readonly ThreadInfo[] = [];

/**
 * 计算项目水位线，并向组件暴露可见行、隐藏数与展开/收起入口。
 * @param input 项目序列、当前会话、关注集合与搜索禁用状态
 * @returns 水位线派生结果
 */
export function useSessionListWatermarks({
  groups,
  currentId,
  attentionIds,
  disabled = false,
}: SessionListWatermarksInput): SessionListWatermarks {
  /** 已保存的用户展开量或历史自动抬升量，Infinity 表示已显示全部 */
  const [marks, setMarks] = useState<Readonly<Record<string, number>>>({});

  /** 按项目键索引的入参，供回调读取 */
  const groupByKey = useMemo(
    () => new Map(groups.map((group) => [group.key, group])),
    [groups],
  );

  /** 当前关注状态要求的最低水位线 */
  const baselines = useMemo(() => {
    /** 项目键到自动基线的映射 */
    const result = new Map<string, number>();
    for (const group of groups) {
      result.set(
        group.key,
        baselineSessionWatermark(group.sessions, currentId, attentionIds),
      );
    }
    return result;
  }, [groups, currentId, attentionIds]);

  useEffect(() => {
    setMarks((previous) => {
      if (disabled) {
        return Object.keys(previous).length === 0 ? previous : {};
      }
      /** 仍存在且未折叠的项目键 */
      const activeKeys = new Set(
        groups.filter((group) => !group.collapsed).map((group) => group.key),
      );
      /** 下一次状态；未变化时返回原引用避免重渲染 */
      let next: Record<string, number> | null = null;
      for (const key of Object.keys(previous)) {
        if (!activeKeys.has(key)) {
          next ??= { ...previous };
          delete next[key];
        }
      }
      for (const [key, baseline] of baselines) {
        if (!activeKeys.has(key)) {
          continue;
        }
        /** 当前项目已保存的水位线 */
        const current = next?.[key] ?? previous[key] ?? 0;
        if (baseline > current) {
          next ??= { ...previous };
          next[key] = baseline;
        }
      }
      return next ?? previous;
    });
  }, [baselines, disabled, groups]);

  /** 读取项目当前生效的水位线（自动基线与保存量的较大值） */
  const effectiveWatermark = useCallback(
    (key: string): number => {
      /** 对应项目入参 */
      const group = groupByKey.get(key);
      if (!group) {
        return SESSION_WATERMARK_BASE;
      }
      return Math.max(baselines.get(key) ?? SESSION_WATERMARK_BASE, marks[key] ?? 0);
    },
    [baselines, groupByKey, marks],
  );

  const visibleFor = useCallback(
    (key: string): readonly ThreadInfo[] => {
      /** 对应项目入参 */
      const group = groupByKey.get(key);
      if (!group) {
        return EMPTY_ROWS;
      }
      if (disabled) {
        return group.sessions;
      }
      return sliceSessionRowsByWatermark(group.sessions, effectiveWatermark(key)).rows;
    },
    [disabled, effectiveWatermark, groupByKey],
  );

  const hiddenCountFor = useCallback(
    (key: string): number => {
      /** 对应项目入参 */
      const group = groupByKey.get(key);
      if (!group || disabled) {
        return 0;
      }
      return sliceSessionRowsByWatermark(group.sessions, effectiveWatermark(key)).hiddenCount;
    },
    [disabled, effectiveWatermark, groupByKey],
  );

  const expandedFor = useCallback(
    (key: string): boolean => hiddenCountFor(key) === 0,
    [hiddenCountFor],
  );

  const canToggle = useCallback(
    (key: string): boolean => {
      /** 对应项目入参 */
      const group = groupByKey.get(key);
      if (!group || group.collapsed || disabled) {
        return false;
      }
      return sliceSessionRowsByWatermark(
        group.sessions,
        baselines.get(key) ?? SESSION_WATERMARK_BASE,
      ).hiddenCount > 0;
    },
    [baselines, disabled, groupByKey],
  );

  const toggle = useCallback(
    (key: string) => {
      if (disabled) {
        return;
      }
      /** 对应项目入参 */
      const group = groupByKey.get(key);
      if (!group || group.collapsed) {
        return;
      }
      /** 当前生效水位线 */
      const effective = effectiveWatermark(key);
      /** 当前生效水位线下的切片 */
      const slice = sliceSessionRowsByWatermark(group.sessions, effective);
      if (slice.hiddenCount === 0) {
        setMarks((previous) => {
          if (!(key in previous)) {
            return previous;
          }
          /** 去掉该项目展开量的新状态 */
          const next = { ...previous };
          delete next[key];
          return next;
        });
        return;
      }
      setMarks((previous) => ({
        ...previous,
        [key]: nextSessionWatermark(effective, slice.hiddenCount),
      }));
    },
    [disabled, effectiveWatermark, groupByKey],
  );

  return useMemo(
    () => ({ visibleFor, hiddenCountFor, expandedFor, canToggle, toggle }),
    [visibleFor, hiddenCountFor, expandedFor, canToggle, toggle],
  );
}
