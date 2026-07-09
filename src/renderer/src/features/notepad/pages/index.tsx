import { TxtPage } from './TxtPage';
import { MarkdownPage } from './MarkdownPage';
import { WorkPage } from './WorkPage';
import { DocumentType } from '../types/document';
import type { FC } from 'react';

/**
 * 文档类型对应的页面组件映射
 * 根据标签页的 type 字段渲染对应的编辑器页面
 */
export const DocTypePageMap: Record<DocumentType, FC<{ docType: DocumentType }>> = {
  txt: TxtPage,
  markdown: MarkdownPage,
  work: WorkPage,
};
