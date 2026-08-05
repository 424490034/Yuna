// info Bash 命令渲染器 - 命令预览 + ANSI 清理 + 输出截断

import React, { useMemo, useState, useCallback } from 'react';
import type { ToolRendererProps } from './ToolRenderer.types';
import {
  RendererContainer,
  CommandPreview,
  ResultContainer,
  ResultPreview,
  ErrorResult,
  StatusIndicator,
  ExpandButton,
} from './ToolRenderer.styles';

// info ANSI ESC 字符（使用 fromCharCode 避免触发 no-control-regex 规则）
const ESC_CHAR = String.fromCharCode(27);
// info ANSI 转义序列正则
const ANSI_REGEX = new RegExp(ESC_CHAR + '\\[[0-9;]*[a-zA-Z]', 'g');

// info 输出截断阈值
const OUTPUT_MAX_LENGTH = 1000;

// info 清理 ANSI 转义序列
function stripAnsi(text: string): string {
  return text.replace(ANSI_REGEX, '');
}

// info Bash 命令渲染器组件
export const BashToolRenderer: React.FC<ToolRendererProps> = ({
  toolCall,
  toolResult,
  isStreaming,
}) => {
  // info 展开状态
  const [expanded, setExpanded] = useState(false);

  // info 提取命令
  const command = useMemo(() => {
    const args = toolCall.data.args || {};
    return (args.command as string) || (args.input as string) || '';
  }, [toolCall.data.args]);

  // info 清理后的输出
  const cleanOutput = useMemo(() => {
    if (!toolResult?.data.result) return null;
    return stripAnsi(toolResult.data.result);
  }, [toolResult?.data.result]);

  // info 是否需要截断
  const needsTruncate = useMemo(() => {
    return cleanOutput !== null && cleanOutput.length > OUTPUT_MAX_LENGTH;
  }, [cleanOutput]);

  // info 显示的输出（截断或完整）
  const displayOutput = useMemo(() => {
    if (cleanOutput === null) return null;
    if (needsTruncate && !expanded) {
      return cleanOutput.slice(0, OUTPUT_MAX_LENGTH);
    }
    return cleanOutput;
  }, [cleanOutput, needsTruncate, expanded]);

  // info 是否为错误结果
  const isError = useMemo(() => {
    return Boolean(toolResult?.data.isError);
  }, [toolResult?.data.isError]);

  // info 切换展开
  const handleToggleExpand = useCallback(() => {
    setExpanded((prev) => !prev);
  }, []);

  return (
    <RendererContainer>
      {/* 状态指示器 */}
      <StatusIndicator $isError={isError} />

      {/* 命令预览 */}
      {command && <CommandPreview>{command}</CommandPreview>}

      {/* 输出结果 */}
      {displayOutput !== null && (
        <ResultContainer>
          {isError ? (
            <ErrorResult>{displayOutput}</ErrorResult>
          ) : (
            <ResultPreview>{displayOutput}</ResultPreview>
          )}

          {/* 截断展开按钮 */}
          {needsTruncate && (
            <ExpandButton onClick={handleToggleExpand}>
              {expanded ? '收起' : `展开全部（共 ${cleanOutput?.length} 字符）`}
            </ExpandButton>
          )}
        </ResultContainer>
      )}

      {/* 流式输出中提示 */}
      {isStreaming && !toolResult && (
        <span>执行中…</span>
      )}
    </RendererContainer>
  );
};
