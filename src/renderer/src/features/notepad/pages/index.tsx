import { MarkdownPage } from './MarkdownPage';
import { WorkPage } from './WorkPage';
import { DocumentType, EditorCommands } from '../types/document';
import type { FC, MutableRefObject } from 'react';

/**
 * 页面组件通用 Props
 */
export interface NotepadPageProps {
  docType: DocumentType;
  tabId: string;
  content: string;
  onContentChange: (tabId: string, content: string) => void;
  /** 编辑器命令 ref，供 NotepadContent 调用编辑器操作 */
  editorRef: MutableRefObject<EditorCommands | null>;
}

/**
 * 文档类型对应的页面组件映射
 * Txt 和 Markdown 统一使用 MarkdownPage（TipTap WYSIWYG 编辑器）
 */
export const DocTypePageMap: Record<DocumentType, FC<NotepadPageProps>> = {
  txt: MarkdownPage,
  markdown: MarkdownPage,
  work: WorkPage,
};
