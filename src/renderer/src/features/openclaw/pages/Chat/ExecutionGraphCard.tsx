/**
 * 执行图卡片组件
 * 显示 Agent 运行的执行步骤图，支持折叠/展开
 */
import { useState } from 'react';
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  DownOutlined,
  RightOutlined,
  ToolOutlined,
  MessageOutlined,
  LinkOutlined,
  BranchesOutlined,
} from '@ant-design/icons';
import styled, { css } from 'styled-components';
import type { TaskStep } from './task-visualization';

/** 执行图卡片属性 */
interface ExecutionGraphCardProps {
  agentLabel: string;
  steps: TaskStep[];
  active: boolean;
  /** 是否隐藏尾部的"思考中..."指示器 */
  suppressThinking?: boolean;
  /** 受控展开状态 */
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
}

const TOOL_ROW_EXTRA_INDENT_PX = 8;

/** 动画省略号 */
function AnimatedDots({ className }: { className?: string }) {
  return (
    <AnimatedDotsContainer className={className}>
      <Dot $delay={0}>.</Dot>
      <Dot $delay={150}>.</Dot>
      <Dot $delay={300}>.</Dot>
    </AnimatedDotsContainer>
  );
}

/** 步骤状态图标 */
function GraphStatusIcon({ status }: { status: TaskStep['status'] }) {
  if (status === 'completed') return <CheckCircleOutlined style={{ fontSize: 16 }} />;
  if (status === 'error') return <CloseCircleOutlined style={{ fontSize: 16 }} />;
  return <CircleDashedIcon />;
}

/** 步骤详情卡片 */
function StepDetailCard({ step }: { step: TaskStep }) {
  const [expanded, setExpanded] = useState(false);
  const hasDetail = !!step.detail;
  const isNarration = step.kind === 'message';
  const isTool = step.kind === 'tool';
  const isThinking = step.kind === 'thinking';
  const showRunningDots = (isTool || isThinking) && step.status === 'running';
  const hideStatusText = isTool && step.status === 'completed';
  const detailPreview = step.detail?.replace(/\s+/g, ' ').trim();
  const canExpand = hasDetail;
  const displayLabel = isThinking ? '思考中' : step.label;

  return (
    <StepDetailCardContainer $isTool={isTool} $isNarration={isNarration} $isThinking={isThinking}>
      <StepButton
        type="button"
        $canExpand={canExpand}
        $isTool={isTool}
        onClick={() => {
          if (!canExpand) return;
          setExpanded((value) => !value);
        }}
      >
        <StepContentContainer>
          {(!isNarration && !isThinking || expanded) && (
            <StepHeader>
              <StepLabel>{displayLabel}</StepLabel>
              {isTool && step.label === 'web_fetch' && step.url && (
                <StepLink
                  href={step.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  title={step.url}
                >
                  <LinkOutlined style={{ fontSize: 12 }} />
                </StepLink>
              )}
              {isTool && detailPreview && !expanded && (
                <StepPreview>{detailPreview}</StepPreview>
              )}
              {!hideStatusText && !showRunningDots && (
                <StepStatusBadge>{step.status === 'running' ? '运行中' : step.status === 'completed' ? '完成' : '错误'}</StepStatusBadge>
              )}
              {showRunningDots && <AnimatedDots />}
              {step.depth > 1 && (
                <StepStatusBadge>分支</StepStatusBadge>
              )}
            </StepHeader>
          )}
          {step.detail && !expanded && !isTool && (
            <StepDetailPreview $isThinking={isThinking}>{step.detail}</StepDetailPreview>
          )}
        </StepContentContainer>
        {canExpand && (
          <ExpandIcon>
            {expanded ? <DownOutlined style={{ fontSize: 14 }} /> : <RightOutlined style={{ fontSize: 14 }} />}
          </ExpandIcon>
        )}
      </StepButton>
      {step.detail && expanded && canExpand && isTool && (() => {
        let formatted = step.detail;
        try {
          formatted = JSON.stringify(JSON.parse(step.detail), null, 2);
        } catch { /* not valid JSON */ }
        return (
          <ExpandedDetailBlock>
            <DetailPre>{formatted}</DetailPre>
          </ExpandedDetailBlock>
        );
      })()}
      {step.detail && expanded && canExpand && (isNarration || isThinking) && (
        <ExpandedDetailBlock>
          <DetailPre>{step.detail}</DetailPre>
        </ExpandedDetailBlock>
      )}
    </StepDetailCardContainer>
  );
}

export function ExecutionGraphCard({
  agentLabel,
  steps,
  active,
  suppressThinking = false,
  expanded: controlledExpanded,
  onExpandedChange,
}: ExecutionGraphCardProps) {
  const [uncontrolledExpanded, setUncontrolledExpanded] = useState(active);
  const [prevActive, setPrevActive] = useState(active);
  if (prevActive !== active) {
    setPrevActive(active);
    if (controlledExpanded == null && uncontrolledExpanded !== active) {
      setUncontrolledExpanded(active);
    }
  }

  const isControlled = controlledExpanded != null;
  const expanded = isControlled ? controlledExpanded : uncontrolledExpanded;
  const setExpanded = (next: boolean) => {
    if (!isControlled) setUncontrolledExpanded(next);
    onExpandedChange?.(next);
  };

  const toolCount = steps.filter((step) => step.kind === 'tool').length;
  const processCount = steps.length - toolCount;
  const shouldShowTrailingThinking = active && !suppressThinking;

  if (!expanded) {
    return (
      <CollapsedButton
        type="button"
        data-testid="chat-execution-graph"
        data-collapsed="true"
        onClick={() => setExpanded(true)}
      >
        <RightOutlined style={{ fontSize: 12 }} />
        <span>执行图: {toolCount} 工具, {processCount} 步骤</span>
      </CollapsedButton>
    );
  }

  return (
    <ExpandedContainer data-testid="chat-execution-graph" data-collapsed="false">
      <CollapseButton
        type="button"
        data-testid="chat-execution-graph-collapse"
        onClick={() => setExpanded(false)}
      >
        <DownOutlined style={{ fontSize: 12 }} />
        <span>执行图</span>
      </CollapseButton>

      <StepsContainer>
        <AgentRunRow style={{ marginLeft: `${TOOL_ROW_EXTRA_INDENT_PX}px` }}>
          <StepIconContainer>
            <BranchesOutlined style={{ fontSize: 14, color: 'hsl(var(--muted-foreground))' }} />
          </StepIconContainer>
          <AgentLabel>{agentLabel} 运行</AgentLabel>
        </AgentRunRow>

        {steps.map((step) => {
          const alignedIndentOffset = (
            step.kind === 'tool'
            || step.kind === 'message'
            || step.kind === 'thinking'
          ) ? TOOL_ROW_EXTRA_INDENT_PX : 0;
          const rowMarginLeft = (Math.max(step.depth - 1, 0) * 24) + alignedIndentOffset;
          return (
            <StepRow key={step.id}>
              <StepConnector style={{ marginLeft: `${rowMarginLeft}px` }}>
                <ConnectorLine />
              </StepConnector>
              <StepItem style={{ marginLeft: `${rowMarginLeft}px` }}>
                <StepIconContainer>
                  {step.depth > 1 && <BranchLine />}
                  {step.kind === 'thinking'
                    ? <MessageOutlined style={{ fontSize: 14, color: 'hsl(var(--muted-foreground))' }} />
                    : step.kind === 'tool'
                      ? <ToolOutlined style={{ fontSize: 14, color: 'hsl(var(--muted-foreground))' }} />
                      : step.kind === 'message'
                        ? <MessageOutlined style={{ fontSize: 14, color: 'hsl(var(--muted-foreground))' }} />
                        : <GraphStatusIcon status={step.status} />}
                </StepIconContainer>
                <StepDetailCard step={step} />
              </StepItem>
            </StepRow>
          );
        })}
        {shouldShowTrailingThinking && (
          <StepRow>
            <StepConnector style={{ marginLeft: `${TOOL_ROW_EXTRA_INDENT_PX}px` }}>
              <ConnectorLine />
            </StepConnector>
            <StepItem style={{ marginLeft: `${TOOL_ROW_EXTRA_INDENT_PX}px` }}>
              <StepIconSpacer />
              <TrailingThinking>
                <span style={{ fontWeight: 500 }}>思考中</span>
                <AnimatedDots className="inline" />
              </TrailingThinking>
            </StepItem>
          </StepRow>
        )}
      </StepsContainer>
    </ExpandedContainer>
  );
}

const AnimatedDotsContainer = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 1px;
  line-height: 1;
  color: hsl(var(--muted-foreground));
`;

const Dot = styled.span<{ $delay: number }>`
  display: inline-block;
  animation: bounce 1.4s infinite;
  animation-delay: ${({ $delay }) => $delay}ms;
  @keyframes bounce {
    0%, 80%, 100% { transform: translateY(0); }
    40% { transform: translateY(-4px); }
  }
`;

const CircleDashedIcon = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border: 1.5px dashed hsl(var(--muted-foreground));
  border-radius: 50%;
`;

const StepDetailCardContainer = styled.div<{ $isTool: boolean; $isNarration: boolean; $isThinking: boolean }>`
  min-width: 0;
  flex: 1;
  color: hsl(var(--muted-foreground));
  ${({ $isTool, $isNarration, $isThinking }) =>
    ($isTool || $isNarration || $isThinking)
      ? css`padding: 0;`
      : css`
        border-radius: 12px;
        border: 1px solid hsl(var(--border));
        background: hsl(var(--card) / 0.4);
        padding: 8px 12px;
      `}
`;

const StepButton = styled.button<{ $canExpand: boolean; $isTool: boolean }>`
  display: flex;
  width: 100%;
  gap: 8px;
  text-align: left;
  align-items: ${({ $isTool }) => $isTool ? 'center' : 'flex-start'};
  cursor: ${({ $canExpand }) => $canExpand ? 'pointer' : 'default'};
  background: none;
  border: none;
  padding: 0;
  color: inherit;
  font: inherit;
`;

const StepContentContainer = styled.div`
  min-width: 0;
  flex: 1;
`;

const StepHeader = styled.div`
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 8px;
`;

const StepLabel = styled.p`
  shrink: 0;
  font-size: 14px;
  font-weight: 500;
  color: hsl(var(--muted-foreground));
  margin: 0;
`;

const StepLink = styled.a`
  shrink: 0;
  color: hsl(var(--muted-foreground));
  &:hover {
    color: hsl(var(--foreground));
  }
`;

const StepPreview = styled.p`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  line-height: 16px;
  color: hsl(var(--muted-foreground) / 0.8);
  margin: 0;
`;

const StepStatusBadge = styled.span`
  border-radius: 9999px;
  background: hsl(var(--foreground) / 0.05);
  padding: 1px 8px;
  font-size: 10px;
  font-weight: 500;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: hsl(var(--muted-foreground));
`;

const StepDetailPreview = styled.p<{ $isThinking: boolean }>`
  color: hsl(var(--muted-foreground));
  font-size: 13px;
  line-height: ${({ $isThinking }) => $isThinking ? '20px' : '24px'};
  margin-top: 2px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
`;

const ExpandIcon = styled.span`
  margin-top: 2px;
  shrink: 0;
  color: hsl(var(--muted-foreground));
`;

const ExpandedDetailBlock = styled.div`
  margin-top: 12px;
  border-radius: 8px;
  border: 1px solid hsl(var(--border));
  background: hsl(var(--foreground) / 0.03);
  padding: 8px 12px;
`;

const DetailPre = styled.pre`
  white-space: pre-wrap;
  word-break: break-words;
  font-size: 12px;
  line-height: 20px;
  color: hsl(var(--muted-foreground));
  margin: 0;
`;

const CollapsedButton = styled.button`
  display: flex;
  width: 100%;
  align-items: center;
  gap: 8px;
  border-radius: 8px;
  padding: 6px 8px;
  text-align: left;
  font-size: 12px;
  color: hsl(var(--muted-foreground));
  transition: background-color 0.15s, color 0.15s;
  background: none;
  border: none;
  cursor: pointer;
  &:hover {
    background: hsl(var(--foreground) / 0.05);
  }
`;

const ExpandedContainer = styled.div`
  width: 100%;
  padding: 0;
  color: hsl(var(--muted-foreground));
`;

const CollapseButton = styled.button`
  display: flex;
  width: 100%;
  align-items: center;
  gap: 8px;
  border-radius: 8px;
  padding: 6px 8px;
  text-align: left;
  font-size: 12px;
  color: hsl(var(--muted-foreground));
  transition: background-color 0.15s, color 0.15s;
  background: none;
  border: none;
  cursor: pointer;
  &:hover {
    background: hsl(var(--foreground) / 0.05);
  }
`;

const StepsContainer = styled.div`
  margin-top: 0;
  padding: 0;
`;

const AgentRunRow = styled.div`
  display: flex;
  align-items: center;
  gap: 2px;
  margin-top: 2px;
`;

const StepIconContainer = styled.div`
  display: flex;
  width: 24px;
  shrink: 0;
  justify-content: center;
  position: relative;
  align-items: center;
  height: 24px;
  color: hsl(var(--muted-foreground));
`;

const AgentLabel = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  font-weight: 500;
  color: hsl(var(--muted-foreground));
`;

const StepRow = styled.div`
  margin-top: 2px;
`;

const StepConnector = styled.div`
  padding-left: 12px;
`;

const ConnectorLine = styled.div`
  margin-left: 12px;
  height: 4px;
  width: 1px;
  background: hsl(var(--border));
`;

const StepItem = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 2px;
`;

const BranchLine = styled.div`
  position: absolute;
  left: -12px;
  top: 50%;
  height: 1px;
  width: 12px;
  transform: translateY(-50%);
  background: hsl(var(--border));
`;

const StepIconSpacer = styled.div`
  width: 24px;
  shrink: 0;
`;

const TrailingThinking = styled.div`
  min-width: 0;
  flex: 1;
  font-size: 14px;
  color: hsl(var(--muted-foreground));
  display: flex;
  align-items: center;
  gap: 4px;
`;
