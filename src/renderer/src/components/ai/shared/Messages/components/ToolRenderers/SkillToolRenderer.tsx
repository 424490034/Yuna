// info Skill 调用渲染器 - Skill 图标 + 名称 + 参数 + 结果

import React, { useMemo } from 'react';
import { ThunderboltOutlined } from '@ant-design/icons';
import type { ToolRendererProps } from './ToolRenderer.types';
import {
  RendererContainer,
  ToolTitleRow,
  ParamsTable,
  ParamsRow,
  ParamKey,
  ParamValue,
  ResultContainer,
  ResultPreview,
  ErrorResult,
  StatusIndicator,
} from './ToolRenderer.styles';

// info Skill 调用渲染器组件
export const SkillToolRenderer: React.FC<ToolRendererProps> = ({
  toolCall,
  toolResult,
  isStreaming,
}) => {
  // info Skill 名称
  const skillName = useMemo(() => {
    const args = toolCall.data.args || {};
    return (args.skillName as string) || (args.skill_name as string) || toolCall.data.toolName;
  }, [toolCall.data.args, toolCall.data.toolName]);

  // info 参数键值对（排除 skillName 本身）
  const paramEntries = useMemo(() => {
    return Object.entries(toolCall.data.args || {}).filter(
      ([key]) => key !== 'skillName' && key !== 'skill_name',
    );
  }, [toolCall.data.args]);

  // info 美化结果
  const prettyResult = useMemo(() => {
    if (!toolResult?.data.result) return null;
    const trimmed = toolResult.data.result.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return JSON.stringify(JSON.parse(trimmed), null, 2);
      } catch {
        // info 非合法 JSON
      }
    }
    return toolResult.data.result;
  }, [toolResult?.data.result]);

  // info 是否为错误
  const isError = useMemo(() => {
    return Boolean(toolResult?.data.isError);
  }, [toolResult?.data.isError]);

  return (
    <RendererContainer>
      {/* 标题行 */}
      <ToolTitleRow>
        <ThunderboltOutlined />
        <span>Skill: {skillName}</span>
        <StatusIndicator $isError={isError} />
        {isStreaming && <span>执行中…</span>}
      </ToolTitleRow>

      {/* 参数表格 */}
      {paramEntries.length > 0 && (
        <ParamsTable>
          <tbody>
            {paramEntries.map(([key, value]) => (
              <ParamsRow key={key}>
                <ParamKey>{key}</ParamKey>
                <ParamValue>
                  {typeof value === 'string' ? value : JSON.stringify(value)}
                </ParamValue>
              </ParamsRow>
            ))}
          </tbody>
        </ParamsTable>
      )}

      {/* 结果预览 */}
      {prettyResult !== null && (
        <ResultContainer>
          {isError ? (
            <ErrorResult>{prettyResult}</ErrorResult>
          ) : (
            <ResultPreview>{prettyResult}</ResultPreview>
          )}
        </ResultContainer>
      )}
    </RendererContainer>
  );
};
