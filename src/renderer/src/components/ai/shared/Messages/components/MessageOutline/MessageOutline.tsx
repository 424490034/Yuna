// info MessageOutline — 消息大纲/目录组件
// info 从 markdown 文本中提取 #/##/### 标题，生成可点击的导航索引
// info 方便长消息阅读时快速跳转到指定章节

import React, { useMemo, useState, useCallback, useEffect } from 'react';
import type { OutlineItem, MessageOutlineProps } from './MessageOutline.types';
import * as S from './MessageOutline.styles';

/**
 * 从 markdown 文本中提取标题，构建 OutlineItem 数组。
 * 支持 # ## ### 三种级别标题。
 */
function extractOutlineItems(text: string): OutlineItem[] {
  const headingRegex = /^(#{1,3})\s+(.+)$/gm;
  const items: OutlineItem[] = [];
  let match: RegExpExecArray | null;

  while ((match = headingRegex.exec(text)) !== null) {
    const level = match[1].length;
    const title = match[2].trim();
    // 生成锚点 ID：去除特殊字符，用中划线连接
    const anchorId = `heading-${title
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5\s-]/g, '')
      .replace(/\s+/g, '-')}`;
    items.push({ title, level, anchorId });
  }

  return items;
}

/**
 * 构建树形结构（将 h2/h3 归入最近的 h1 下）。
 * 简单实现：仅按顺序扁平显示，通过缩进体现层级。
 */
function buildHierarchy(items: OutlineItem[]): OutlineItem[] {
  if (items.length === 0) return [];

  // 扁平显示，按 level 缩进
  return items;
}

/**
 * 获取当前阅读位置对应的标题索引。
 * 使用 IntersectionObserver 跟踪各标题的可见性。
 */
function useActiveHeading(anchorIds: string[]): string | null {
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => {
    if (anchorIds.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        // 找到第一个进入视口的标题
        const visibleEntry = entries.find((entry) => entry.isIntersecting);
        if (visibleEntry) {
          setActiveId(visibleEntry.target.id);
        }
      },
      { rootMargin: '-80px 0px -80% 0px', threshold: 0 },
    );

    const elements = anchorIds
      .map((id) => document.getElementById(id))
      .filter(Boolean) as HTMLElement[];

    elements.forEach((el) => observer.observe(el));

    return () => {
      elements.forEach((el) => observer.unobserve(el));
      observer.disconnect();
    };
  }, [anchorIds]);

  return activeId;
}

/** 默认最大显示标题数 */
const DEFAULT_MAX_ITEMS = 30;

/**
 * MessageOutline — 消息大纲/目录组件。
 * 当 markdown 文本包含 3+ 个标题时，生成可点击的导航索引。
 */
export const MessageOutline: React.FC<MessageOutlineProps> = ({
  text,
  onNavigate,
  maxItems = DEFAULT_MAX_ITEMS,
  visible = false,
}) => {
  // info 提取标题
  const outlineItems = useMemo(() => {
    const items = extractOutlineItems(text);
    return buildHierarchy(items).slice(0, maxItems > 0 ? maxItems : undefined);
  }, [text, maxItems]);

  // info 锚点 ID 列表
  const anchorIds = useMemo(
    () => outlineItems.map((item) => item.anchorId),
    [outlineItems],
  );

  // info 当前活跃标题
  const activeHeading = useActiveHeading(anchorIds);

  // info 导航到标题
  const handleNavigate = useCallback(
    (anchorId: string) => {
      const el = document.getElementById(anchorId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        onNavigate?.(anchorId);
      }
    },
    [onNavigate],
  );

  // info 标题不足 3 个时不渲染
  if (outlineItems.length < 3) {
    return null;
  }

  return (
    <S.OutlineContainer $visible={visible}>
      <S.OutlineTitle>目录</S.OutlineTitle>
      <S.OutlineList>
        {outlineItems.map((item) => (
          <S.OutlineItemRow
            key={item.anchorId}
            $level={item.level}
            $active={activeHeading === item.anchorId}
            onClick={() => handleNavigate(item.anchorId)}
            title={item.title}
          >
            {item.title}
          </S.OutlineItemRow>
        ))}
      </S.OutlineList>
    </S.OutlineContainer>
  );
};
