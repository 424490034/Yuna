// info CodeBlock — 代码块高亮展示组件，支持复制功能
import React, { useCallback, useState, useRef } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { CodeBlockContainer, CodeBlockHeader, CodeLanguage, CopyButton } from '../shared';

// info 组件 Props
export interface CodeBlockProps {
  // info 编程语言标识（如 javascript、typescript、python 等）
  language: string;
  // info 代码内容
  code: string;
}

// info 代码内容区域（使用 pre/code 实现基础高亮）
const CodeContent = styled.pre`
  margin: 0;
  padding: 12px 16px;
  font-size: ${FontSize.Small};
  font-family: 'Cascadia Code', 'Fira Code', 'Courier New', Courier, monospace;
  color: ${Color.TextOnPrimary};
  background: ${Color.TextColor};
  line-height: 1.6;
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-word;
  tab-size: 2;

  & code {
    font-family: inherit;
    font-size: inherit;
  }
`;

// info 复制状态提示文本的过渡时间（毫秒）
const COPY_RESET_DELAY = 2000;

// info CodeBlock 组件 — 代码块高亮展示
export function CodeBlock(props: CodeBlockProps): JSX.Element {
  const { language, code } = props;

  // info 复制按钮文字状态
  const [copyText, setCopyText] = useState('复制');

  // info 定时器引用，用于恢复复制按钮文字
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // info 复制代码到剪贴板
  const handleCopy = useCallback(() => {
    // info 清除之前的定时器
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }

    navigator.clipboard.writeText(code).then(
      () => {
        // info 复制成功，更新按钮文字
        setCopyText('已复制');
        // info 2 秒后恢复按钮文字
        timerRef.current = setTimeout(() => {
          setCopyText('复制');
          timerRef.current = null;
        }, COPY_RESET_DELAY);
      },
      () => {
        // info 复制失败提示
        setCopyText('复制失败');
        timerRef.current = setTimeout(() => {
          setCopyText('复制');
          timerRef.current = null;
        }, COPY_RESET_DELAY);
      }
    );
  }, [code]);

  // info 显示的语言名称（未指定时显示 "plaintext"）
  const displayLanguage = language && language.length > 0 ? language : 'plaintext';

  return (
    <CodeBlockContainer>
      {/* info 代码块头部：语言标签 + 复制按钮 */}
      <CodeBlockHeader>
        <CodeLanguage>{displayLanguage}</CodeLanguage>
        <CopyButton onClick={handleCopy}>{copyText}</CopyButton>
      </CodeBlockHeader>

      {/* info 代码内容区域 */}
      <CodeContent>
        <code>{code}</code>
      </CodeContent>
    </CodeBlockContainer>
  );
}
