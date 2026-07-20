// info WebFetchToolRenderer — 网页抓取工具渲染器
// info 在时间线中展示 WebFetch 工具调用，包含目标 URL、响应状态和内容预览
import React, { useMemo, useState, useCallback } from 'react';
import styled from 'styled-components';
import { LinkOutlined, LoadingOutlined, CheckCircleFilled, CloseCircleFilled, DownOutlined, RightOutlined } from '@ant-design/icons';
// info 设计 token
import { Radius } from '../../../../../../styles/Radius';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { FontFamily } from '../../../../../../styles/FontFamily';

// ─── 类型定义 ─────────────────────────────────────────────

/** WebFetchToolRenderer Props */
export interface WebFetchToolRendererProps {
  /** 工具参数 */
  args: Record<string, unknown>;
  /** 工具执行结果 */
  result?: string;
  /** 是否正在流式输出 */
  isStreaming?: boolean;
  /** 是否为错误结果 */
  isError?: boolean;
}

// ─── 样式组件 ─────────────────────────────────────────────

// info 渲染器容器
const Container = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 0;
`;

// info 头部行
const HeaderRow = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

// info URL 徽标
const UrlBadge = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  background: var(--primary-light);
  color: var(--primary);
  border-radius: ${Radius.Full};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  max-width: 350px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 展开/折叠按钮
const ToggleButton = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: transparent;
  border: none;
  color: var(--text-secondary);
  cursor: pointer;
  font-size: ${FontSize.XSmall};
  padding: 2px 4px;

  &:hover {
    color: var(--primary);
  }
`;

// info 内容预览
const ContentPreview = styled.div`
  margin-left: 4px;
  padding: 8px;
  background: var(--background-secondary);
  border-radius: ${Radius.Medium};
  border: 1px solid var(--border-color);
  font-size: ${FontSize.XXSmall};
  font-family: ${FontFamily.Mono};
  color: var(--text-primary);
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 250px;
  overflow-y: auto;
  line-height: 1.5;
`;

// info 错误结果
const ErrorResult = styled.div`
  margin-left: 4px;
  font-size: ${FontSize.XSmall};
  color: var(--error);
  display: flex;
  align-items: center;
  gap: 4px;
`;

// ─── 组件 ─────────────────────────────────────────────────

/** WebFetchToolRenderer — 网页抓取工具渲染器 */
const WebFetchToolRendererComponent: React.FC<WebFetchToolRendererProps> = ({
  args,
  result,
  isStreaming,
  isError,
}) => {
  // info 内容展开状态
  const [expanded, setExpanded] = useState(false);
  const handleToggle = useCallback(() => setExpanded((prev) => !prev), []);

  // info 提取 URL
  const url = useMemo(() => {
    return (args.url as string) || '';
  }, [args]);

  // info 是否有内容可展示
  const hasContent = !!result && result.length > 0;

  // info 截断长内容
  const displayContent = useMemo(() => {
    if (!result) return '';
    return result.length > 800 ? result.slice(0, 800) + '\n...（内容过长已截断）' : result;
  }, [result]);

  return (
    <Container>
      {/* 头部行 */}
      <HeaderRow>
        <UrlBadge>
          <LinkOutlined style={{ fontSize: 10 }} />
          {url || '抓取网页'}
        </UrlBadge>
        {isStreaming && <LoadingOutlined style={{ color: 'var(--primary)', fontSize: 12 }} />}
        {!isStreaming && result && !isError && (
          <CheckCircleFilled style={{ color: 'var(--success)', fontSize: 12 }} />
        )}
        {!isStreaming && isError && (
          <CloseCircleFilled style={{ color: 'var(--error)', fontSize: 12 }} />
        )}
        {hasContent && !isError && (
          <ToggleButton onClick={handleToggle}>
            {expanded ? <DownOutlined /> : <RightOutlined />}
            内容
          </ToggleButton>
        )}
      </HeaderRow>

      {/* 内容预览 */}
      {expanded && hasContent && !isError && (
        <ContentPreview>{displayContent}</ContentPreview>
      )}

      {/* 流式等待 */}
      {isStreaming && !result && (
        <div style={{ fontSize: FontSize.XSmall, color: 'var(--text-secondary)', marginLeft: 4 }}>
          抓取中...
        </div>
      )}

      {/* 错误结果 */}
      {isError && result && (
        <ErrorResult>
          <CloseCircleFilled style={{ fontSize: 11 }} />
          抓取失败: {result}
        </ErrorResult>
      )}
    </Container>
  );
};

WebFetchToolRendererComponent.displayName = 'WebFetchToolRenderer';

export const WebFetchToolRenderer = React.memo(WebFetchToolRendererComponent);

export default WebFetchToolRenderer;
