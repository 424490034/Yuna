// info ReportArtifactsRenderer — 报告/产出物渲染器
// info 在时间线中展示子智能体生成的报告和产出物，包含结构化内容、摘要和详细视图
import React, { useMemo, useState, useCallback, useRef, useEffect } from 'react';
import styled from 'styled-components';
import { FileTextOutlined, DownOutlined, RightOutlined, CopyOutlined } from '@ant-design/icons';
// info 设计 token
import { Radius } from '../../../../../../styles/Radius';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { FontFamily } from '../../../../../../styles/FontFamily';

// ─── 类型定义 ─────────────────────────────────────────────

/** ReportArtifactsRenderer Props */
export interface ReportArtifactsRendererProps {
  /** 报告/产出物标题 */
  title?: string;
  /** 报告/产出物内容 */
  content: string;
  /** 内容类型（markdown / text / code） */
  contentType?: 'markdown' | 'text' | 'code';
  /** 是否正在流式输出 */
  isStreaming?: boolean;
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

// info 报告徽标
const ReportBadge = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  background: var(--primary-light);
  color: var(--primary);
  border-radius: ${Radius.Full};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
`;

// info 报告标题
const ReportTitle = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: var(--text-primary);
  word-break: break-all;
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

// info 复制按钮
const CopyButton = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 3px;
  background: transparent;
  border: none;
  color: var(--text-secondary);
  cursor: pointer;
  font-size: ${FontSize.XXSmall};
  padding: 2px 4px;
  margin-left: auto;

  &:hover {
    color: var(--primary);
  }
`;

// info 内容区域
const ContentArea = styled.div`
  margin-left: 4px;
  padding: 8px;
  background: var(--background-secondary);
  border-radius: ${Radius.Medium};
  border: 1px solid var(--border-color);
  font-size: ${FontSize.XSmall};
  color: var(--text-primary);
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 400px;
  overflow-y: auto;
  line-height: 1.6;
`;

// info 代码内容区域
const CodeContent = styled.pre`
  margin: 0;
  padding: 8px;
  background: var(--background-secondary);
  border-radius: ${Radius.Medium};
  border: 1px solid var(--border-color);
  font-size: ${FontSize.XXSmall};
  font-family: ${FontFamily.Mono};
  color: var(--text-primary);
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 400px;
  overflow-y: auto;
  line-height: 1.5;
`;

// info 内容摘要（折叠时显示）
const ContentSummary = styled.div`
  margin-left: 4px;
  font-size: ${FontSize.XSmall};
  color: var(--text-secondary);
  line-height: 1.5;
  max-height: 60px;
  overflow: hidden;
  position: relative;

  &::after {
    content: '';
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    height: 20px;
    background: linear-gradient(transparent, var(--background-secondary));
  }
`;

// ─── 组件 ─────────────────────────────────────────────────

/** ReportArtifactsRenderer — 报告/产出物渲染器 */
const ReportArtifactsRendererComponent: React.FC<ReportArtifactsRendererProps> = ({
  title,
  content,
  contentType = 'text',
}) => {
  // info 展开状态
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  // info 复制状态定时器引用（组件卸载时清理避免 setState on unmounted）
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleToggle = useCallback(() => setExpanded((prev) => !prev), []);
  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(content).then(() => {
      setCopied(true);
      // info 清理上一次的定时器避免重叠
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    }).catch(() => {});
  }, [content]);

  // info 组件卸载时清理复制定时器
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  // info 是否有内容
  const hasContent = content.length > 0;

  // info 内容摘要（前 100 字符）
  const summary = useMemo(() => {
    if (!hasContent) return '';
    const clean = content.replace(/\n+/g, ' ').trim();
    return clean.length > 100 ? clean.slice(0, 100) + '...' : clean;
  }, [content, hasContent]);

  if (!hasContent) return null;

  return (
    <Container>
      {/* 头部行 */}
      <HeaderRow>
        <ReportBadge>
          <FileTextOutlined style={{ fontSize: 10 }} />
          {contentType === 'code' ? '代码' : contentType === 'markdown' ? '文档' : '产出物'}
        </ReportBadge>
        {title && <ReportTitle>{title}</ReportTitle>}
        <ToggleButton onClick={handleToggle}>
          {expanded ? <DownOutlined /> : <RightOutlined />}
          {expanded ? '收起' : '展开'}
        </ToggleButton>
        <CopyButton onClick={handleCopy}>
          <CopyOutlined style={{ fontSize: 10 }} />
          {copied ? '已复制' : '复制'}
        </CopyButton>
      </HeaderRow>

      {/* 内容摘要（折叠时） */}
      {!expanded && summary && (
        <ContentSummary>{summary}</ContentSummary>
      )}

      {/* 完整内容（展开时） */}
      {expanded && (
        contentType === 'code' ? (
          <CodeContent>{content}</CodeContent>
        ) : (
          <ContentArea>{content}</ContentArea>
        )
      )}
    </Container>
  );
};

ReportArtifactsRendererComponent.displayName = 'ReportArtifactsRenderer';

export const ReportArtifactsRenderer = React.memo(ReportArtifactsRendererComponent);

export default ReportArtifactsRenderer;