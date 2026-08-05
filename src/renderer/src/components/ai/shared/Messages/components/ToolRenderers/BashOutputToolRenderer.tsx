// info Bash 输出渲染器 - 独立渲染命令执行结果，含退出码/stdout/stderr/ANSI 清理/智能截断

import React, { useMemo, useState, useCallback } from 'react';
import { CodeOutlined } from '@ant-design/icons';
import type { ToolRendererProps } from './ToolRenderer.types';
import {
  RendererContainer,
  ToolTitleRow,
  ResultContainer,
  ResultPreview,
  ErrorResult,
  StatusIndicator,
  ExpandButton,
} from './ToolRenderer.styles';

// info ANSI 转义序列正则
const ESC_CHAR = String.fromCharCode(27);
const ANSI_REGEX = new RegExp(ESC_CHAR + '\\[[0-9;]*[a-zA-Z]', 'g');

// info 输出截断阈值
const OUTPUT_MAX_LENGTH = 1000;

// info 清理 ANSI 转义序列
function stripAnsi(text: string): string {
  return text.replace(ANSI_REGEX, '');
}

// info Bash 输出渲染器组件
export const BashOutputToolRenderer: React.FC<ToolRendererProps> = ({
  toolCall,
  toolResult,
  isStreaming,
}) => {
  // info 展开状态
  const [expanded, setExpanded] = useState(false);

  // info 提取参数（稳定引用，避免 useMemo 依赖变化）
  const args = useMemo(() => toolCall.data.args || {}, [toolCall.data.args]);

  // info 退出码
  const exitCode = useMemo(() => {
    return (args.exit_code as number) ?? (args.exitCode as number) ?? null;
  }, [args]);

  // info 清理后的 stdout
  const stdout = useMemo(() => {
    const raw = (args.stdout as string) || '';
    return stripAnsi(raw);
  }, [args]);

  // info 清理后的 stderr
  const stderr = useMemo(() => {
    const raw = (args.stderr as string) || '';
    return stripAnsi(raw);
  }, [args]);

  // info 是否存在输出
  const hasOutput = stdout.length > 0 || stderr.length > 0;

  // info 合并后的输出（用于截断判断）
  const combinedOutput = useMemo(() => {
    const parts: string[] = [];
    if (stdout) parts.push(`[stdout]\n${stdout}`);
    if (stderr) parts.push(`[stderr]\n${stderr}`);
    return parts.join('\n\n');
  }, [stdout, stderr]);

  // info 是否需要截断
  const needsTruncate = combinedOutput.length > OUTPUT_MAX_LENGTH;

  // info 结果中的错误回退
  const isError = useMemo(() => {
    return Boolean(toolResult?.data.isError) || (exitCode !== null && exitCode !== 0);
  }, [toolResult?.data.isError, exitCode]);

  // info 切换展开
  const handleToggleExpand = useCallback(() => {
    setExpanded((prev) => !prev);
  }, []);

  return (
    <RendererContainer>
      {/* 标题行 */}
      <ToolTitleRow>
        <CodeOutlined />
        <StatusIndicator $isError={isError} />
        <span>Bash 输出</span>
        {exitCode !== null && (
          <span>（退出码: {exitCode}）</span>
        )}
        {isStreaming && <span>执行中…</span>}
      </ToolTitleRow>

      {/* 输出内容 */}
      {hasOutput && (
        <ResultContainer>
          {/* stdout */}
          {stdout.length > 0 && (
            <ResultPreview>
              {needsTruncate && !expanded
                ? stdout.slice(0, OUTPUT_MAX_LENGTH)
                : stdout}
            </ResultPreview>
          )}

          {/* stderr */}
          {stderr.length > 0 && (
            <ErrorResult>
              {needsTruncate && !expanded
                ? stderr.slice(0, OUTPUT_MAX_LENGTH)
                : stderr}
            </ErrorResult>
          )}

          {/* 截断展开按钮 */}
          {needsTruncate && (
            <ExpandButton onClick={handleToggleExpand}>
              {expanded
                ? '收起'
                : `展开全部（共 ${combinedOutput.length} 字符）`}
            </ExpandButton>
          )}
        </ResultContainer>
      )}

      {/* 回退显示原始结果 */}
      {!hasOutput && toolResult?.data.result && (
        <ResultContainer>
          {isError ? (
            <ErrorResult>{toolResult.data.result}</ErrorResult>
          ) : (
            <ResultPreview>{toolResult.data.result}</ResultPreview>
          )}
        </ResultContainer>
      )}

      {/* 流式提示 */}
      {isStreaming && !toolResult && !hasOutput && (
        <span>执行中…</span>
      )}
    </RendererContainer>
  );
};