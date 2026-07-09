/**
 * Monaco 差异查看器
 * 使用 Monaco Diff Editor 展示修改前后内容的行级对比
 */
import { useCallback, useEffect, useRef, useMemo } from 'react';
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
import { FileOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { languageForPath } from '../../lib/monaco/loader';

/* 差异编辑器容器 */
const DiffContainer = styled.div`
  width: 100%;
  min-height: 400px;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid ${Color.BorderPrimary};
`;

/* 状态提示 */
const StateHint = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 200px;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Medium};
  text-align: center;
`;

/* MonacoDiffViewer 属性 */
interface MonacoDiffViewerProps {
  /* 原始内容 */
  originalContent: string;
  /* 修改后内容 */
  modifiedContent: string;
  /* 文件路径（用于推断语言） */
  filePath?: string;
  /* 主题 */
  theme?: string;
}

/* Monaco 差异查看器组件 */
export function MonacoDiffViewer({
  originalContent,
  modifiedContent,
  filePath,
  theme = 'vs-dark',
}: MonacoDiffViewerProps) {
  /* 容器引用 */
  const containerRef = useRef<HTMLDivElement>(null);
  /* Diff Editor 实例 */
  const diffEditorRef = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);

  /* 推断语言 */
  const language = useMemo(() => languageForPath(filePath || ''), [filePath]);

  /* 创建差异编辑器 */
  const createDiffEditor = useCallback(() => {
    if (!containerRef.current) return;

    const diffEditor = monaco.editor.createDiffEditor(containerRef.current, {
      readOnly: true,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      wordWrap: 'on',
      automaticLayout: true,
      renderSideBySide: true,
      theme,
    });

    const originalModel = monaco.editor.createModel(originalContent, language);
    const modifiedModel = monaco.editor.createModel(modifiedContent, language);

    diffEditor.setModel({
      original: originalModel,
      modified: modifiedModel,
    });

    diffEditorRef.current = diffEditor;
  }, [originalContent, modifiedContent, language, theme]);

  /* 销毁编辑器 */
  const disposeEditor = useCallback(() => {
    if (diffEditorRef.current) {
      diffEditorRef.current.dispose();
      diffEditorRef.current = null;
    }
  }, []);

  /* 初始化和清理 */
  useEffect(() => {
    if (!originalContent && !modifiedContent) return;
    disposeEditor();
    const timer = setTimeout(() => createDiffEditor(), 0);
    return () => {
      clearTimeout(timer);
      disposeEditor();
    };
  }, [createDiffEditor, disposeEditor, originalContent, modifiedContent]);

  /* 无内容 */
  if (!originalContent && !modifiedContent) {
    return (
      <StateHint>
        <FileOutlined style={{ fontSize: 24 }} />
        <span>无可对比内容</span>
      </StateHint>
    );
  }

  return <DiffContainer ref={containerRef} />;
}
