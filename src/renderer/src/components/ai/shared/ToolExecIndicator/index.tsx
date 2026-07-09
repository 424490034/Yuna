import { useMemo } from 'react';
import type { ToolCallState } from '../types';
import { ToolWrapper, StatusIcon, ToolName, ErrorText } from './styles';

// info 工具执行指示器 Props
interface ToolExecIndicatorProps {
  // info 工具调用状态映射
  toolCalls: Map<string, ToolCallState>;
}

// info 状态图标映射
const STATUS_ICONS: Record<string, string> = {
  pending: '⏳',
  running: '🔄',
  done: '✅',
  error: '❌',
};

// info 工具执行状态指示器
// info 展示 AI 工具调用的执行状态列表，每项包含状态图标、工具名称和错误信息
export function ToolExecIndicator(props: ToolExecIndicatorProps): JSX.Element | null {
  const { toolCalls } = props;

  const entries = useMemo(() => Array.from(toolCalls.values()), [toolCalls]);

  if (entries.length === 0) return null;

  return (
    <>
      {entries.map((tc, index) => (
        <ToolWrapper key={`${tc.toolName}_${index}`}>
          <StatusIcon $status={tc.status}>
            {STATUS_ICONS[tc.status] ?? '⏳'}
          </StatusIcon>
          <ToolName>{tc.toolName}</ToolName>
          {tc.status === 'error' && tc.errorMessage && (
            <ErrorText>{tc.errorMessage}</ErrorText>
          )}
        </ToolWrapper>
      ))}
    </>
  );
}
