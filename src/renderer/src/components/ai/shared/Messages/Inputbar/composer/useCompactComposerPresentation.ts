// info 紧凑型 Composer 展示模式 Hook
// info 基于 Cherry Studio useCompactComposerPresentation 设计迁移
// info 检测编辑器内容是否可适配单行紧凑模式，自动切换紧凑/常规展示

import type React from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

// info 溢出差值（像素）
const COMPOSER_OVERFLOW_TOLERANCE_PX = 1;

// info 紧凑型展示选项
type CompactComposerPresentationOptions = {
  // info 是否启用紧凑模式
  enabled: boolean;
  // info 编辑器框架 ref
  frameRef: React.RefObject<HTMLDivElement | null>;
  // info 是否正在输入法组合输入
  isComposing: () => boolean;
};

// info 紧凑度测量结果
type CompactMeasurement = {
  // info 展示模式
  presentation: 'compact' | 'regular';
  // info 测量版本号
  revision: number;
};

// info 紧凑型 Composer 展示 Hook
export function useCompactComposerPresentation({
  enabled,
  frameRef,
  isComposing,
}: CompactComposerPresentationOptions) {
  // info 请求的测量版本号
  const [requestedRevision, setRequestedRevision] = useState(0);
  // info 当前测量结果
  const [measurement, setMeasurement] = useState<CompactMeasurement>({
    presentation: 'compact',
    revision: -1,
  });
  // info 是否已调度测量
  const measurementScheduledRef = useRef(false);
  // info 组件是否已挂载
  const mountedRef = useRef(true);
  // info 上次启用状态
  const wasEnabledRef = useRef(enabled);

  // info 请求测量（微任务调度，避免 React 批量更新冲突）
  const requestMeasurement = useCallback(() => {
    if (!enabled || isComposing() || measurementScheduledRef.current) return;

    measurementScheduledRef.current = true;
    queueMicrotask(() => {
      measurementScheduledRef.current = false;
      if (mountedRef.current) {
        setRequestedRevision((revision) => revision + 1);
      }
    });
  }, [enabled, isComposing]);

  // info 挂载/卸载追踪
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // info 测量逻辑：检查编辑器是否有显式换行、溢出或紧凑行溢出
  useLayoutEffect(() => {
    if (!enabled) {
      wasEnabledRef.current = false;
      return;
    }

    // info 刚启用时立即请求测量
    if (!wasEnabledRef.current) {
      wasEnabledRef.current = true;
      requestMeasurement();
      return;
    }

    // info 测量已是最新版本，跳过
    if (measurement.revision === requestedRevision || isComposing()) return;

    const frame = frameRef.current;
    const editorElement = frame?.querySelector<HTMLElement>('.composer-tiptap');
    const compactRowElement = frame?.closest<HTMLElement>('[data-composer-compact-row]');
    if (!editorElement || !compactRowElement) return;

    // info 检查是否有显式硬换行（用户手动换行）
    const hasExplicitHardBreak =
      editorElement.querySelector(':scope > p > br:not(.ProseMirror-trailingBreak)') !== null;
    // info 检查编辑器内容是否溢出
    const hasEditorOverflow =
      editorElement.scrollHeight > editorElement.clientHeight + COMPOSER_OVERFLOW_TOLERANCE_PX;
    // info 检查紧凑行是否溢出
    const hasCompactRowOverflow =
      compactRowElement.scrollWidth > compactRowElement.clientWidth + COMPOSER_OVERFLOW_TOLERANCE_PX;

    setMeasurement({
      presentation:
        hasExplicitHardBreak || hasEditorOverflow || hasCompactRowOverflow ? 'regular' : 'compact',
      revision: requestedRevision,
    });
  }, [enabled, frameRef, isComposing, measurement.revision, requestMeasurement, requestedRevision]);

  // info 监听编辑器内容变化，自动触发重新测量
  useEffect(() => {
    if (!enabled) return;

    const frame = frameRef.current;
    const inputbarElement = frame?.closest<HTMLElement>('[data-composer-inputbar]');
    if (!frame || !inputbarElement) return;

    // info 监听 frame 内的 DOM 变化（字符数据、子节点增删、子树）
    const mutationObserver = new MutationObserver(requestMeasurement);
    mutationObserver.observe(frame, {
      characterData: true,
      childList: true,
      subtree: true,
    });

    // info 监听输入栏宽度变化
    let lastInputbarWidth = inputbarElement.getBoundingClientRect().width;
    const resizeObserver =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver((entries) => {
            const nextInputbarWidth =
              entries[0]?.contentRect.width ?? inputbarElement.getBoundingClientRect().width;
            if (nextInputbarWidth === lastInputbarWidth) return;

            lastInputbarWidth = nextInputbarWidth;
            requestMeasurement();
          });
    resizeObserver?.observe(inputbarElement);

    return () => {
      mutationObserver.disconnect();
      resizeObserver?.disconnect();
    };
  }, [enabled, frameRef, requestMeasurement]);

  // info 测量是否待定（版本号不匹配）
  const measurementPending = measurement.revision !== requestedRevision;

  return {
    // info 是否为紧凑模式
    isCompact: enabled && (measurementPending || measurement.presentation === 'compact'),
    // info 请求测量
    requestMeasurement,
  };
}