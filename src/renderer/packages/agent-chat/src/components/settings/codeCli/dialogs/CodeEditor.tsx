// info 可编辑 Monaco 编辑器（受控组件，用于 raw 配置文件编辑）
// info 复用 ide 侧 monaco worker 环境（utils/monacoEnvironment），主题跟随窗口亮暗（useDomColorScheme）
import { useCallback, useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
// info ide 侧 worker 环境按 label 分发编辑器/json/ts worker（幂等安装，见 utils/monacoEnvironment）
import '../../../../utils/monacoEnvironment';
// info JSON 语言贡献（语法高亮 + 校验 worker）
import 'monaco-editor/esm/vs/language/json/monaco.contribution';
import { FontSize } from '../../../../vendor/renderer/packages/ide/src/styles/FontSize';
import { codeCliTheme } from '../codeCliTheme';
import { useDomColorScheme } from '../../../../utils/useDomColorScheme';

// info 编辑器容器
const EditorContainer = styled.div<{ height: string }>`
  width: 100%;
  height: ${(props) => props.height};
  border: 1px solid ${codeCliTheme.borderDefault};
  border-radius: 8px;
  overflow: hidden;
  font-size: ${FontSize.XSmall};
`;

// info 扩展名 → Monaco 语言映射（raw 配置文件仅覆盖 json 与纯文本类）
const LANGUAGE_BY_EXT: Record<string, string> = {
  '.json': 'json',
  '.toml': 'plaintext',
  '.env': 'plaintext',
  '.ini': 'plaintext',
};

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

// info 根据扩展名推断 Monaco 语言（未匹配回退纯文本）
function resolveLanguageByExt(extension: string): string {
  return LANGUAGE_BY_EXT[extension.toLowerCase()] ?? 'plaintext';
}

// info 可编辑 Monaco 编辑器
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

  // info 窗口亮暗档位（驱动 Monaco 主题切换）
  const colorScheme = useDomColorScheme();
  // info 深色 vs-dark / 浅色 vs
  const monacoTheme = colorScheme === 'dark' ? 'vs-dark' : 'vs';
  // info 主题以 ref 持有：创建时取当前值，主题切换由下方 setTheme effect 实时更新，避免重建编辑器
  const monacoThemeRef = useRef(monacoTheme);
  monacoThemeRef.current = monacoTheme;

  // info 解析语言（显式 language > extension 推断）
  const resolvedLanguage = language ?? resolveLanguageByExt(extension);
  // info 官方服务图终态标记：未落定前不创建编辑器
  const [serviceGraphReady, setServiceGraphReady] = useState(false);

  // info 初始化编辑器
  const createEditor = useCallback(() => {
    if (!containerRef.current || editorRef.current) return;
    // info 创建受控编辑器实例
    const editorInstance = monaco.editor.create(containerRef.current, {
      value: latestValueRef.current,
      language: resolvedLanguage,
      theme: monacoThemeRef.current,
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
    // info 编辑内容变化时回调外层（外部驱动期间跳过）
    editorInstance.onDidChangeModelContent(() => {
      if (externalUpdateRef.current) return;
      const next = editorInstance.getValue();
      latestValueRef.current = next;
      onChangeRef.current(next);
    });
    editorRef.current = editorInstance;
  }, [resolvedLanguage]);

  // info 销毁编辑器
  const disposeEditor = useCallback(() => {
    if (editorRef.current) {
      editorRef.current.dispose();
      editorRef.current = null;
    }
  }, []);

  // info 创建/销毁生命周期（延后一帧确保容器完成布局）
  useEffect(() => {
    if (!serviceGraphReady) {
      return;
    }
    // info 延迟创建计时器
    const timer = setTimeout(() => createEditor(), 0);
    return () => {
      clearTimeout(timer);
      disposeEditor();
    };
  }, [createEditor, disposeEditor, serviceGraphReady]);

  // info 等官方 initialize 终态后再创建编辑器；订阅语义保证 failed 迟到落定后仍会放行
  useEffect(() => {
    let unsubscribe: (() => void) | null = null;
    let disposed = false;
    void import('../../../../../../ide/src/features/yuna/extensions/monacoServiceGraphReady').then((mod) => {
      if (disposed) {
        return;
      }
      unsubscribe = mod.subscribeMonacoServiceGraphReady((ok) => setServiceGraphReady(ok));
    });
    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, []);

  // info 语言切换时重建模型语言（保留当前内容）
  useEffect(() => {
    if (!editorRef.current) return;
    externalUpdateRef.current = true;
    // info 当前编辑器模型
    const model = editorRef.current.getModel();
    if (model) monaco.editor.setModelLanguage(model, resolvedLanguage);
    externalUpdateRef.current = false;
  }, [resolvedLanguage]);

  // info 主题变化时切换 Monaco 全局主题（无需重建编辑器）
  useEffect(() => {
    monaco.editor.setTheme(monacoTheme);
  }, [monacoTheme]);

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
