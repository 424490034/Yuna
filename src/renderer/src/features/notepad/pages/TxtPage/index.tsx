/**
 * TxtPage - 纯文本编辑器页面
 *
 * 使用 Monaco Editor 提供纯文本编辑功能，
 * 支持语法高亮、行号、自动换行等完整编辑体验。
 */
import React, { memo, useCallback } from 'react';
import styled from 'styled-components';
import MonacoEditor from 'react-monaco-editor';
import type { NotepadPageProps } from '../index';

/**
 * 加载 Monaco Worker 配置。
 * 通过 side-effect import 确保自托管 Worker 线程（editor/json/ts/css/html）正确初始化，
 * 避免 Monaco Editor 回退到 CDN 加载模式。
 */
import '../../../openclaw/lib/monaco/loader';

/**
 * 编辑器容器。
 * 占满父容器全部宽高，隐藏溢出，确保编辑器区域不产生额外滚动。
 */
const EditorContainer = styled.div`
  width: 100%;
  height: 100%;
  overflow: hidden;
`;

/**
 * TxtPage 组件。
 *
 * 接收 `NotepadPageProps`，使用 Monaco Editor 以 `plaintext` 语言模式渲染内容。
 * 内容变更时通过 `onContentChange` 回调同步到上层状态管理。
 */
export const TxtPage = memo<NotepadPageProps>(({ tabId, content, onContentChange }) => {
  /**
   * 编辑器内容变更回调。
   * 将 Monaco Editor 的最新内容同步到上层，触发状态更新。
   */
  const handleChange = useCallback(
    (newValue: string) => {
      onContentChange(tabId, newValue);
    },
    [onContentChange, tabId],
  );

  return (
    <EditorContainer>
      <MonacoEditor
        language="plaintext"
        theme="vs-dark"
        value={content}
        onChange={handleChange}
        options={{
          readOnly: false,
          minimap: { enabled: false },
          wordWrap: 'on',
          automaticLayout: true,
          scrollBeyondLastLine: false,
        }}
      />
    </EditorContainer>
  );
});

TxtPage.displayName = 'TxtPage';
