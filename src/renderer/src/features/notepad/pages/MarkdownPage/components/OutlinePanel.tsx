/**
 * OutlinePanel - 编辑器右侧目录侧边栏
 *
 * 类似 Notion-like editor 的目录面板，提取文章标题结构，
 * 支持点击跳转和当前标题高亮。
 */
import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import type { Editor } from '@tiptap/core';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';

/* ── 类型定义 ── */

/** 目录项 */
interface HeadingItem {
  /** 唯一标识 */
  id: string;
  /** 标题等级 1-6 */
  level: number;
  /** 标题文本 */
  text: string;
  /** 在文档中的 ProseMirror 位置偏移 */
  pos: number;
}

/* ── 样式定义 ── */

/** 目录面板容器 */
const Panel = styled.aside<{ $open: boolean }>`
  width: ${(props) => (props.$open ? '220px' : '0')};
  overflow: hidden;
  border-left: 1px solid ${(props) => props.theme.outlineBorder};
  background: ${(props) => props.theme.outlineBg};
  transition: width 0.2s ease;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
`;

/** 目录头部 */
const PanelHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.SemiBold};
  color: ${(props) => props.theme.textSecondary};
  border-bottom: 1px solid ${(props) => props.theme.outlineBorder};
  user-select: none;
`;

/** 目录列表容器（可滚动） */
const HeadingList = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 6px 0;
`;

/** 单个目录项 */
const HeadingItemButton = styled.button<{
  $level: number;
  $active: boolean;
}>`
  display: block;
  width: 100%;
  text-align: left;
  padding: 5px 14px 5px ${(props) => 14 + (props.$level - 1) * 16}px;
  border: none;
  background: ${(props) => (props.$active ? props.theme.outlineActiveBg : 'transparent')};
  color: ${(props) => (props.$active ? props.theme.outlineActiveText : props.theme.outlineText)};
  font-size: ${(props) => {
    // H1 稍大，逐级减小
    const sizes = [FontSize.Medium, FontSize.Small, FontSize.XSmall, FontSize.XSmall, FontSize.XSmall, FontSize.XSmall];
    return sizes[props.$level - 1] || FontSize.XSmall;
  }};
  font-weight: ${(props) => (props.$active ? FontWeight.SemiBold : FontWeight.Regular)};
  line-height: 1.4;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: background 0.12s, color 0.12s;

  &:hover {
    background: ${(props) => (props.$active ? props.theme.outlineActiveBg : props.theme.outlineHoverBg)};
  }
`;

/** 空状态提示 */
const EmptyHint = styled.div`
  padding: 24px 14px;
  color: ${(props) => props.theme.outlineText};
  font-size: ${FontSize.XSmall};
  text-align: center;
  line-height: 1.6;
  user-select: none;
`;

/* ── 工具函数 ── */

/**
 * 从编辑器中提取所有标题节点
 */
function extractHeadings(editor: Editor): HeadingItem[] {
  const headings: HeadingItem[] = [];
  let idCounter = 0;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      const text = node.textContent.trim();
      if (text) {
        headings.push({ id: `outline-h-${idCounter++}`, level: node.attrs.level as number, text, pos });
      } else {
        headings.push({ id: `outline-h-${idCounter++}`, level: node.attrs.level as number, text: '(空标题)', pos });
      }
    }
  });
  return headings;
}

/**
 * 根据当前选区位置，找到最近的标题项
 */
function findActiveHeading(headings: HeadingItem[], selectionPos: number): string | null {
  if (headings.length === 0) return null;
  let activeId: string = headings[0].id;
  for (const h of headings) {
    if (h.pos <= selectionPos) {
      activeId = h.id;
    } else {
      break;
    }
  }
  return activeId;
}

/* ── 组件 ── */

interface OutlinePanelProps {
  /** TipTap 编辑器实例 */
  editor: Editor | null;
  /** 是否展开 */
  isOpen: boolean;
  /** 切换展开 */
  onToggle: () => void;
}

export const OutlinePanel = memo<OutlinePanelProps>(function OutlinePanel({ editor, isOpen, onToggle }) {
  /** 标题列表 */
  const [headings, setHeadings] = useState<HeadingItem[]>([]);
  /** 当前激活标题 ID */
  const [activeId, setActiveId] = useState<string | null>(null);
  /** 列表容器 ref，用于自动滚动到激活项 */
  const listRef = useRef<HTMLDivElement>(null);

  /** 提取标题 + 计算激活 */
  const updateOutline = useCallback(() => {
    if (!editor) return;
    const items = extractHeadings(editor);
    setHeadings(items);
    const sel = editor.state.selection;
    setActiveId(findActiveHeading(items, sel.$from.pos));
  }, [editor]);

  /** 监听编辑器内容变化和选区变化 */
  useEffect(() => {
    if (!editor) return;
    editor.on('update', updateOutline);
    editor.on('selectionUpdate', updateOutline);
    // 初始提取
    updateOutline();
    return () => {
      editor.off('update', updateOutline);
      editor.off('selectionUpdate', updateOutline);
    };
  }, [editor, updateOutline]);

  /** 激活项变化时自动滚动到可视区 */
  useEffect(() => {
    if (!isOpen || !listRef.current || !activeId) return;
    const activeEl = listRef.current.querySelector(`[data-outline-id="${activeId}"]`);
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [activeId, isOpen]);

  /** 点击目录项：跳转并聚焦到对应标题位置 */
  const handleHeadingClick = useCallback(
    (pos: number) => {
      if (!editor) return;
      editor.chain().focus().setTextSelection(pos).scrollIntoView().run();
    },
    [editor],
  );

  /** 计算是否有内容可显示 */
  const hasHeadings = headings.length > 0;

  return (
    <Panel $open={isOpen}>
      <PanelHeader>
        <span>目录</span>
        <button
          onClick={onToggle}
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            color: 'inherit',
            fontSize: FontSize.Small,
            padding: '0 4px',
            lineHeight: 1,
          }}
          title="关闭目录"
        >
          ✕
        </button>
      </PanelHeader>
      {hasHeadings ? (
        <HeadingList ref={listRef}>
          {headings.map((h) => (
            <HeadingItemButton
              key={h.id}
              data-outline-id={h.id}
              $level={h.level}
              $active={activeId === h.id}
              onClick={() => handleHeadingClick(h.pos)}
              title={h.text}
            >
              {h.text}
            </HeadingItemButton>
          ))}
        </HeadingList>
      ) : (
        <EmptyHint>
          当前文档暂无标题结构
          <br />
          使用 H1-H6 可生成目录
        </EmptyHint>
      )}
    </Panel>
  );
});
