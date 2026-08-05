// info AskUserQuestion 工具渲染器 — 展示用户提问（问题文本、选项、选择模式）
import React, { useMemo } from 'react';
import type { ToolRendererProps } from './ToolRenderer.types';
import {
  RendererContainer,
  ToolTitleRow,
  ParamsTable,
  ParamsRow,
  ParamKey,
  ParamValue,
} from './ToolRenderer.styles';

// info AskUserQuestion 工具渲染器组件
export const AskUserQuestionRenderer: React.FC<ToolRendererProps> = ({
  toolCall,
  isStreaming,
}) => {
  // info 问题文本
  const question = useMemo(() => {
    const args = toolCall.data.args || {};
    return (args.question as string) || (args.prompt as string) || '';
  }, [toolCall.data.args]);

  // info 选项列表
  const options = useMemo(() => {
    const args = toolCall.data.args || {};
    const raw = args.options || args.choices || [];
    if (Array.isArray(raw)) {
      return raw.map((o: unknown) => {
        if (typeof o === 'string') return o;
        if (typeof o === 'object' && o !== null) {
          return (o as Record<string, unknown>).label || (o as Record<string, unknown>).value || String(o);
        }
        return String(o);
      });
    }
    return [];
  }, [toolCall.data.args]);

  // info 是否多选
  const multiSelect = useMemo(() => {
    const args = toolCall.data.args || {};
    return Boolean(args.multiSelect || args.multi_select);
  }, [toolCall.data.args]);

  return (
    <RendererContainer>
      {/* 标题行 */}
      <ToolTitleRow>
        <span>❓ 用户提问</span>
        {isStreaming && <span>（等待回答…）</span>}
      </ToolTitleRow>

      {/* 问题文本 */}
      {question && (
        <ParamsTable>
          <tbody>
            <ParamsRow>
              <ParamKey>问题</ParamKey>
              <ParamValue>{question}</ParamValue>
            </ParamsRow>
          </tbody>
        </ParamsTable>
      )}

      {/* 选项列表 */}
      {options.length > 0 && (
        <ParamsTable>
          <tbody>
            <ParamsRow>
              <ParamKey>选项</ParamKey>
              <ParamValue>
                {multiSelect ? '（多选）' : '（单选）'}
                {' '}
                {options.join(' | ')}
              </ParamValue>
            </ParamsRow>
          </tbody>
        </ParamsTable>
      )}
    </RendererContainer>
  );
};