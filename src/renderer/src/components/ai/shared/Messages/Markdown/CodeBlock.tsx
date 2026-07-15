// info CodeBlock - 代码块高亮展示组件，使用 @ant-design/x CodeHighlighter 支持语法高亮和复制
import React, { useCallback, useState, useRef, useMemo, useEffect } from 'react';
import styled from 'styled-components';
import { CodeHighlighter } from '@ant-design/x';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';

// info 组件 Props
export interface CodeBlockProps {
  // info 编程语言标识（如 javascript、typescript、python 等）
  language: string;
  // info 代码内容
  code: string;
}

// info 代码块头部容器（语言标签 + 复制按钮）
const HeaderContainer = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  background: ${Color.EdgeWhiteAlpha10};
`;

// info 代码块语言标签
const LanguageLabel = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextDesc};
`;

// info 复制按钮
const StyledCopyButton = styled.button`
  background: transparent;
  border: none;
  color: ${Color.TextDesc};
  cursor: pointer;
  font-size: ${FontSize.Small};
  padding: 2px 6px;
  border-radius: 4px;

  &:hover {
    color: ${Color.TextOnPrimary};
    background: ${Color.EdgeWhiteAlpha20};
  }
`;

// info 复制状态提示文本的过渡时间（毫秒）
const COPY_RESET_DELAY = 2000;

// info CodeBlock 组件 - 代码块高亮展示
export function CodeBlock(props: CodeBlockProps): JSX.Element {
  const { language, code } = props;

  // info 复制按钮文字状态
  const [copyText, setCopyText] = useState('复制');

  // info 定时器引用，用于恢复复制按钮文字
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // info 组件卸载时清除定时器，避免内存泄漏
  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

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
      },
    );
  }, [code]);

  // info 显示的语言名称（未指定时显示 "plaintext"）
  const displayLanguage = useMemo(
    () => (language && language.length > 0 ? language : 'plaintext'),
    [language],
  );

  // info CodeHighlighter 头部渲染函数（语言标签 + 复制按钮）
  const renderHeader = useCallback((): React.ReactNode => {
    return (
      <HeaderContainer>
        <LanguageLabel>{displayLanguage}</LanguageLabel>
        <StyledCopyButton onClick={handleCopy}>{copyText}</StyledCopyButton>
      </HeaderContainer>
    );
  }, [displayLanguage, handleCopy, copyText]);

  return (
    <CodeHighlighter lang={displayLanguage} header={renderHeader}>
      {code}
    </CodeHighlighter>
  );
}
