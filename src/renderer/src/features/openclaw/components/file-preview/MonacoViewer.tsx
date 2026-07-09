/**
 * Monaco 代码查看器
 * 使用 Monaco Editor 展示代码内容，支持语法高亮和语言自动检测
 */
import { useCallback, useEffect, useRef, useMemo } from 'react';
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
import { FileOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { languageForPath } from '../../lib/monaco/loader';

/* 编辑器容器 */
const EditorContainer = styled.div`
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

/* MonacoViewer 属性 */
interface MonacoViewerProps {
  /* 代码文本内容 */
  content: string;
  /* 文件路径（用于推断语言） */
  filePath?: string;
  /* 编辑器主题 */
  theme?: string;
}

/* Monaco 代码查看器组件 */
export function MonacoViewer({ content, filePath, theme = 'vs-dark' }: MonacoViewerProps) {
  /* 编辑器容器引用 */
  const editorRef = useRef<HTMLDivElement>(null);
  /* Monaco Editor 实例引用 */
  const monacoRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);

  /* 推断语言 */
  const language = useMemo(() => languageForPath(filePath || ''), [filePath]);

  /* 创建编辑器 */
  const createEditor = useCallback(() => {
    if (!editorRef.current || !content) return;
    const editor = monaco.editor.create(editorRef.current, {
      value: content,
      language,
      theme,
      readOnly: true,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      wordWrap: 'on',
      automaticLayout: true,
      lineNumbers: 'on',
      renderLineHighlight: 'none',
      glyphMargin: false,
      folding: true,
    });
    monacoRef.current = editor;
  }, [content, language, theme]);

  /* 销毁编辑器 */
  const disposeEditor = useCallback(() => {
    if (monacoRef.current) {
      monacoRef.current.dispose();
      monacoRef.current = null;
    }
  }, []);

  /* 初始化和清理 */
  useEffect(() => {
    if (!content) return;
    disposeEditor();
    /* 延迟创建确保 DOM 已渲染 */
    const timer = setTimeout(() => createEditor(), 0);
    return () => {
      clearTimeout(timer);
      disposeEditor();
    };
  }, [content, createEditor, disposeEditor]);

  /* 无内容状态 */
  if (!content) {
    return (
      <StateHint>
        <FileOutlined style={{ fontSize: 24 }} />
        <span>无代码内容</span>
      </StateHint>
    );
  }

  return <EditorContainer ref={editorRef} />;
}
