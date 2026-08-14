// info 可编辑 Monaco 编辑器（受控组件，用于 raw 配置文件编辑）
// info 复用本地自托管 monaco loader，避免外部 CDN
import { useCallback, useEffect, useRef } from 'react';
import styled from 'styled-components';
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
import { Color } from '../../../../../../../styles/Color';
import { languageForExt } from '../../../../../../../features/openclaw/lib/monaco/loader';

// info 编辑器容器
const EditorContainer = styled.div<{ height: string }>`
  width: 100%;
  height: ${(props) => props.height};
  border: 1px solid ${Color.BorderPrimary};
  border-radius: 8px;
  overflow: hidden;
`;

// info 可编辑编辑器接口
export interface CodeEditorProps {
  // info 代码文本（受控值）
  value: string;
  // info 变更回调
  onChange: (value: string) => void;
  // info 文件扩展名（推断 Monaco 语言，如 .json/.toml/.env）
  extension?: string;
  // info 语言（优先于 extension）
  language?: string;
  // info 编辑器高度
  height?: string;
}

/** 可编辑 Monaco 编辑器 */
export function CodeEditor({
  value,
  onChange,
  extension = '.json',
  language,
  height = '260px',
}: CodeEditorProps) {
  // info 容器引用
  const containerRef = useRef<HTMLDivElement>(null);
  // info 编辑器实例引用
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  // info 是否由外部驱动 value（避免 onDidChange 回写死循环）
  const externalUpdateRef = useRef(false);
  // info 编辑中的最新内容（onDidChange 回调闭包避免 stale closure）
  const latestValueRef = useRef(value);
  // info onChange 最新引用（ref 模式避免 onChange 变化触发编辑器重建）
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // info 解析语言（显式 language > extension 推断）
  const resolvedLanguage = language ?? languageForExt(extension);

  // info 初始化编辑器
  const createEditor = useCallback(() => {
    if (!containerRef.current || editorRef.current) return;
    const editor = monaco.editor.create(containerRef.current, {
      value: latestValueRef.current,
      language: resolvedLanguage,
      theme: 'vs-dark',
      readOnly: false,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      wordWrap: 'on',
      automaticLayout: true,
      lineNumbers: 'on',
      renderLineHighlight: 'none',
      glyphMargin: false,
      folding: true,
    });
    editor.onDidChangeModelContent(() => {
      if (externalUpdateRef.current) return;
      const next = editor.getValue();
      latestValueRef.current = next;
      onChangeRef.current(next);
    });
    editorRef.current = editor;
  }, [resolvedLanguage]);

  // info 销毁编辑器
  const disposeEditor = useCallback(() => {
    if (editorRef.current) {
      editorRef.current.dispose();
      editorRef.current = null;
    }
  }, []);

  // info 创建/销毁生命周期
  useEffect(() => {
    const timer = setTimeout(() => createEditor(), 0);
    return () => {
      clearTimeout(timer);
      disposeEditor();
    };
  }, [createEditor, disposeEditor]);

  // info 语言切换时重建编辑器（保留当前内容）
  useEffect(() => {
    if (!editorRef.current) return;
    externalUpdateRef.current = true;
    const model = editorRef.current.getModel();
    if (model) monaco.editor.setModelLanguage(model, resolvedLanguage);
    externalUpdateRef.current = false;
  }, [resolvedLanguage]);

  // info 外部 value 变化时同步编辑器（用户编辑中不回写）
  useEffect(() => {
    latestValueRef.current = value;
    if (!editorRef.current) return;
    if (editorRef.current.getValue() === value) return;
    externalUpdateRef.current = true;
    editorRef.current.setValue(value);
    externalUpdateRef.current = false;
  }, [value]);

  return <EditorContainer ref={containerRef} height={height} />;
}
