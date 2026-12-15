/**
 * DshApprovalCard — 会话内审批卡片（宿主内置 conversation.approval.card Factory 实现）。
 *
 * ui-approval 卡片交互语义：请求标识重置、允许/拒绝、可选的记住选择、
 * 警告标签、键盘 Enter/Escape 快捷应答、等待与应答中状态禁用，全部使用 --void-* 令牌。
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import styled from 'styled-components';

/** 审批警告信息 */
export interface DshApprovalWarning {
  /** 警告标签文案 */
  label: string;
  /** 警告标题 */
  title: string;
  /** 警告详情（多段以空行分隔） */
  detail: string;
}

/** 审批主体（应用图标与名称） */
export interface DshApprovalSubject {
  /** 应用名称 */
  name: string;
  /** 应用图标地址（可选） */
  icon?: string;
}

/** 审批记住选择动作 */
export interface DshApprovalRemember {
  /** 记住并允许 */
  onAllow: () => void | Promise<void>;
  /** 记住并拒绝 */
  onReject: () => void | Promise<void>;
}

/** 审批卡片入参（官方 ApprovalCardInput 等价面） */
export interface DshApprovalCardProps {
  /** 请求键（卡片实例身份，变化时重置内部状态） */
  requestKey?: string;
  /** 标题 */
  title: string;
  /** 描述 */
  description?: string;
  /** 主体 */
  subject?: unknown;
  /** 警告 */
  warning?: DshApprovalWarning;
  /** 允许按钮文案 */
  allowLabel?: string;
  /** 是否可应答（默认可应答） */
  canAnswer?: () => boolean;
  /** 允许一次 */
  onAllow?: () => void | Promise<void>;
  /** 拒绝 */
  onReject?: () => void | Promise<void>;
  /** 记住选择 */
  remember?: DshApprovalRemember;
  /** 宿主译文函数（可选；缺省使用内置中文文案） */
  t?: (key: string, params?: Record<string, string | number>) => string;
}

/** 根容器 */
const ApprovalRoot = styled.div`
  width: 100%;
  display: flex;
  justify-content: center;
`;

/** 卡片主体 */
const ApprovalCardBox = styled.div`
  width: 100%;
  max-width: 620px;
  border: 1px solid var(--void-border);
  border-radius: var(--void-radius-lg);
  background: var(--void-bg-1);
  color: var(--void-fg-1);
  font-size: var(--void-font-size-md);
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
`;

/** 顶部等待条 */
const ApprovalStrip = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: var(--void-font-size-sm);
  color: var(--void-fg-2);
`;

/** 等待圆点 */
const ApprovalDot = styled.span`
  width: 7px;
  height: 7px;
  border-radius: var(--void-pill);
  background: var(--void-status-warning);
  flex: none;
`;

/** 主体行 */
const ApprovalSubjectRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: var(--void-font-weight-semibold);
  color: var(--void-fg-0);
`;

/** 主体图标 */
const ApprovalSubjectIcon = styled.img`
  width: 32px;
  height: 32px;
  border-radius: var(--void-radius-sm);
  object-fit: cover;
`;

/** 标题行 */
const ApprovalHeading = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
`;

/** 标题文本 */
const ApprovalTitle = styled.div`
  font-size: var(--void-font-size-lg);
  font-weight: var(--void-font-weight-semibold);
  color: var(--void-fg-0);
`;

/** 警告标签 */
const ApprovalWarningTag = styled.span`
  font-size: var(--void-font-size-xs);
  font-weight: var(--void-font-weight-medium);
  color: var(--void-status-warning);
  border: 1px solid var(--void-status-warning);
  border-radius: var(--void-pill);
  padding: 1px 8px;
`;

/** 警告说明框 */
const ApprovalWarningBox = styled.div`
  border-left: 2px solid var(--void-status-warning);
  padding: 6px 10px;
  background: var(--void-bg-2);
  border-radius: var(--void-radius-sm);
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

/** 警告标题 */
const ApprovalWarningTitle = styled.div`
  font-size: var(--void-font-size-sm);
  font-weight: var(--void-font-weight-semibold);
  color: var(--void-fg-0);
`;

/** 警告正文 */
const ApprovalWarningParagraph = styled.p`
  margin: 0;
  font-size: var(--void-font-size-sm);
  color: var(--void-fg-2);
  line-height: 1.5;
`;

/** 描述 */
const ApprovalDescription = styled.p`
  margin: 0;
  font-size: var(--void-font-size-md);
  color: var(--void-fg-2);
  line-height: 1.5;
`;

/** 底部动作行 */
const ApprovalActionRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
`;

/** 记住选择标签 */
const ApprovalRememberLabel = styled.label`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--void-font-size-sm);
  color: var(--void-fg-2);
  cursor: pointer;
`;

/** 动作按钮组 */
const ApprovalActions = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
`;

/** 拒绝按钮 */
const ApprovalRejectButton = styled.button`
  appearance: none;
  border: 1px solid var(--void-border);
  background: transparent;
  color: var(--void-fg-1);
  border-radius: var(--void-radius-sm);
  padding: 5px 12px;
  font-size: var(--void-font-size-md);
  cursor: pointer;
  &:disabled {
    opacity: 0.5;
    cursor: default;
  }
`;

/** 允许按钮 */
const ApprovalAllowButton = styled.button`
  appearance: none;
  border: 1px solid transparent;
  background: var(--void-accent);
  color: var(--void-accent-contrast);
  border-radius: var(--void-radius-sm);
  padding: 5px 12px;
  font-size: var(--void-font-size-md);
  font-weight: var(--void-font-weight-medium);
  cursor: pointer;
  &:disabled {
    opacity: 0.5;
    cursor: default;
  }
`;

/**
 * 归一化主体载荷（官方 subject 为 {name, icon?}）
 *
 * @param subject 原始主体
 * @returns 主体对象；非法/缺失为 undefined
 */
function normalizeSubject(subject: unknown): DshApprovalSubject | undefined {
  if (!subject || typeof subject !== 'object') {
    return undefined;
  }
  const record = subject as Record<string, unknown>;
  if (typeof record.name !== 'string' || !record.name) {
    return undefined;
  }
  return {
    name: record.name,
    ...(typeof record.icon === 'string' && record.icon ? { icon: record.icon } : {}),
  };
}

/** 卡片内部流程组件（按 requestKey 重挂载重置状态） */
function ApprovalFlow(props: DshApprovalCardProps): ReactElement {
  const {
    title,
    description,
    subject,
    warning,
    allowLabel,
    canAnswer,
    onAllow,
    onReject,
    remember,
    t,
  } = props;
  // info 应答中状态：禁用按钮并防止重复提交
  const [answered, setAnswered] = useState(false);
  // info 记住选择勾选态
  const [remembered, setRemembered] = useState(false);
  // info 是否已有请求在途（防抖）
  const waitingRef = useRef(false);
  // info 组件存活标记（卸载后不更新状态）
  const activeRef = useRef(true);
  // info 输入法组合态（避免 Enter 组合输入误触发）
  const composingRef = useRef(false);
  // info 组合输入刚结束标记
  const compositionEndedRef = useRef(false);

  useEffect(() => {
    activeRef.current = true;
    return () => {
      activeRef.current = false;
    };
  }, []);

  // info 当前允许动作：勾选记住且存在持久化动作时走记住分支
  const currentAllow = remembered && remember ? remember.onAllow : onAllow;
  // info 当前拒绝动作
  const currentReject = remembered && remember ? remember.onReject : onReject;
  // info 译文兜底
  const translate = useCallback(
    (key: string, fallback: string): string => {
      if (typeof t === 'function') {
        const value = t(key);
        if (typeof value === 'string' && value && value !== key) {
          return value;
        }
      }
      return fallback;
    },
    [t],
  );

  /** 提交一次应答（在途防重、失败回滚） */
  const answer = useCallback(
    (send: (() => void | Promise<void>) | undefined): void => {
      if (!send || waitingRef.current) {
        return;
      }
      if (typeof canAnswer === 'function' && !canAnswer()) {
        return;
      }
      waitingRef.current = true;
      setAnswered(true);
      try {
        const result = send();
        if (result && typeof (result as Promise<void>).catch === 'function') {
          void (result as Promise<void>).catch(() => {
            if (!activeRef.current) {
              return;
            }
            if (typeof canAnswer === 'function' && !canAnswer()) {
              return;
            }
            waitingRef.current = false;
            setAnswered(false);
          });
        }
      } catch {
        waitingRef.current = false;
        setAnswered(false);
      }
    },
    [canAnswer],
  );

  /** 拒绝动作 */
  const answerReject = useCallback(() => {
    answer(currentReject);
  }, [answer, currentReject]);
  /** 允许动作 */
  const answerAllow = useCallback(() => {
    answer(currentAllow);
  }, [answer, currentAllow]);

  /** 键盘快捷应答（Enter 允许 / Escape 拒绝） */
  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>): void => {
      if (event.defaultPrevented) {
        return;
      }
      const target = event.target as Element | null;
      if (
        target
        && typeof target.closest === 'function'
        && target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]') !== null
      ) {
        return;
      }
      if (event.key !== 'Enter' && event.key !== 'Escape') {
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
        return;
      }
      if (event.repeat || composingRef.current || compositionEndedRef.current) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Enter') {
        answerAllow();
      } else {
        answerReject();
      }
    },
    [answerAllow, answerReject],
  );

  // info 归一化主体
  const normalizedSubject = useMemo(() => normalizeSubject(subject), [subject]);
  // info 警告段落
  const warningParagraphs = useMemo(
    () => (warning?.detail ? warning.detail.split('\n\n') : []),
    [warning?.detail],
  );

  return (
    <ApprovalRoot data-approval-key={props.requestKey ?? ''} aria-busy={answered}>
      <ApprovalCardBox
        onKeyDown={handleKeyDown}
        onKeyUpCapture={() => {
          compositionEndedRef.current = false;
        }}
        onCompositionStartCapture={() => {
          composingRef.current = true;
        }}
        onCompositionEndCapture={() => {
          composingRef.current = false;
          compositionEndedRef.current = true;
        }}
      >
        <ApprovalStrip>
          <ApprovalDot />
          {translate('waiting', '等待确认')}
        </ApprovalStrip>
        {normalizedSubject && (
          <ApprovalSubjectRow>
            {normalizedSubject.icon && (
              <ApprovalSubjectIcon src={normalizedSubject.icon} alt="" width={32} height={32} draggable={false} />
            )}
            <span>{normalizedSubject.name}</span>
          </ApprovalSubjectRow>
        )}
        <ApprovalHeading>
          <ApprovalTitle>{title}</ApprovalTitle>
          {warning && <ApprovalWarningTag>{warning.label}</ApprovalWarningTag>}
        </ApprovalHeading>
        {warning && (
          <ApprovalWarningBox role="note">
            <ApprovalWarningTitle>{warning.title}</ApprovalWarningTitle>
            {warningParagraphs.map((paragraph, index) => (
              <ApprovalWarningParagraph key={`${index}-${paragraph}`}>{paragraph}</ApprovalWarningParagraph>
            ))}
          </ApprovalWarningBox>
        )}
        {description !== undefined && <ApprovalDescription>{description}</ApprovalDescription>}
        <ApprovalActionRow>
          {remember && (
            <ApprovalRememberLabel>
              <input
                type="checkbox"
                checked={remembered}
                disabled={answered}
                onChange={(event) => setRemembered(event.target.checked)}
              />
              {normalizedSubject
                ? translate('rememberChoiceForApp', '记住此应用的选择')
                : translate('rememberChoice', '记住我的选择')}
            </ApprovalRememberLabel>
          )}
          <ApprovalActions>
            <ApprovalRejectButton type="button" disabled={answered} onClick={answerReject}>
              {translate('reject', '拒绝')}
            </ApprovalRejectButton>
            <ApprovalAllowButton type="button" disabled={answered} onClick={answerAllow}>
              {allowLabel ?? translate(remember ? 'allow' : 'allowOnce', remember ? '允许' : '允许一次')}
            </ApprovalAllowButton>
          </ApprovalActions>
        </ApprovalActionRow>
      </ApprovalCardBox>
    </ApprovalRoot>
  );
}

/**
 * 宿主内置审批卡片（按 requestKey 重置状态）
 *
 * @param props 审批卡片入参
 * @returns 审批卡片节点
 */
export function DshApprovalCard(props: DshApprovalCardProps): ReactElement {
  return <ApprovalFlow key={props.requestKey ?? ''} {...props} />;
}

export default DshApprovalCard;
