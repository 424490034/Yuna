// info 审批卡拒绝说明输入与空闲超时提示（仅视觉与输入，不承载业务决策）

import type { ReactNode, RefObject } from 'react';
import styled from 'styled-components';
import { FontSize } from '../../vendor/renderer/packages/ide/src/styles/FontSize';
import { Spacing } from '../../vendor/renderer/packages/ide/src/styles/Spacing';
import { useI18n } from '../../i18n/I18nContext';

/** 审批作用域徽标共享类（样式见 features/yuna/styles/index.css） */
const SCOPE_CHIP_CLASS = 'ref-approval-scope-chip';

/** 会话范围勾选行：勾选后点「允许」携带 scope=session */
const ScopeRow = styled.label<{ $degraded: boolean }>`
  display: flex;
  align-items: center;
  gap: ${Spacing.XS};
  margin: 0 16px 10px;
  font-size: ${FontSize.Small};
  color: ${(props) => (props.$degraded ? 'var(--void-fg-3)' : 'var(--void-fg-2)')};
  cursor: ${(props) => (props.$degraded ? 'not-allowed' : 'pointer')};

  input {
    margin: 0;
    accent-color: var(--void-accent);
  }
`;

/** 会话范围勾选行 */
export function ToolApprovalScopeRow({
  degraded,
  children,
}: {
  degraded: boolean;
  children: ReactNode;
}) {
  return <ScopeRow $degraded={degraded}>{children}</ScopeRow>;
}

/** 拒绝说明输入框：有内容时审批主操作变为「拒绝并发送」 */
const DraftField = styled.textarea`
  display: block;
  box-sizing: border-box;
  width: calc(100% - 32px);
  margin: 0 16px 10px;
  padding: 8px 10px;
  min-height: 52px;
  max-height: 120px;
  resize: vertical;
  border-radius: var(--void-radius-lg);
  border: 1px solid var(--void-border-soft);
  background: var(--void-bg-2);
  color: var(--void-fg-0);
  font-size: ${FontSize.Small};
  line-height: 1.5;
  font-family: inherit;

  &::placeholder {
    color: var(--void-fg-3);
  }

  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
`;

/** 空闲超时提示：倒计时进行中或已超时自动拒绝 */
const TimeoutNotice = styled.p<{ $expired: boolean }>`
  margin: 0 16px 10px;
  padding: 6px 10px;
  border-radius: var(--void-radius-lg);
  border: 1px solid ${(props) =>
    props.$expired ? 'var(--void-status-danger)' : 'var(--void-border-soft)'};
  color: ${(props) =>
    props.$expired ? 'var(--void-status-danger-text)' : 'var(--void-fg-2)'};
  font-size: ${FontSize.Small};
  line-height: 1.5;
  word-break: break-word;
`;

/** 输入框属性 */
interface DraftFieldProps {
  value: string;
  placeholder: string;
  disabled: boolean;
  onChange: (value: string) => void;
}

/** 拒绝说明输入框 */
export function ToolApprovalDraftField({ value, placeholder, disabled, onChange }: DraftFieldProps) {
  return (
    <DraftField
      value={value}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      rows={2}
    />
  );
}

/** 超时提示属性 */
interface TimeoutNoticeProps {
  expired: boolean;
  text: string;
}

/** 空闲超时提示 */
export function ToolApprovalTimeoutNotice({ expired, text }: TimeoutNoticeProps) {
  return (
    <TimeoutNotice $expired={expired} role={expired ? 'alert' : undefined}>
      {text}
    </TimeoutNotice>
  );
}

/** 审批操作区属性 */
interface ActionsProps {
  /** 全部按钮禁用（回写中/降级） */
  actionsDisabled: boolean;
  /** 回写进行中 */
  submitting: boolean;
  /** 拒绝按钮引用（挂载后聚焦） */
  denyButtonRef: RefObject<HTMLButtonElement | null>;
  /** 「始终允许」文案与回调（缺省不渲染） */
  allowAlwaysLabel?: string;
  onAllowAlways?: () => void | Promise<void>;
  /** 拒绝文案与回调 */
  denyLabel: string;
  onDeny: () => void;
  /** 拒绝并发送文案与回调 */
  denyAndSendLabel: string;
  onDenyWithMessage?: (message: string) => void | Promise<void>;
  /** 说明草稿 */
  draft: string;
  /** 是否切换为「拒绝并发送」主操作 */
  denyAndSend: boolean;
  /** 允许文案与回调 */
  allowLabel: string;
  onAllow: (scope?: 'session') => void;
  /** 会话范围勾选态 */
  sessionScope: boolean;
  /** 回写门闩包装 */
  runAction: (action: () => void | Promise<void>) => void;
}

/** 审批操作按钮组 */
export function ToolApprovalActions({
  actionsDisabled,
  submitting,
  denyButtonRef,
  allowAlwaysLabel,
  onAllowAlways,
  denyLabel,
  onDeny,
  denyAndSendLabel,
  onDenyWithMessage,
  draft,
  denyAndSend,
  allowLabel,
  onAllow,
  sessionScope,
  runAction,
}: ActionsProps) {
  const { t } = useI18n();
  return (
    <div className="ref-tool-approval-inline-actions" aria-busy={submitting}>
      <button
        type="button"
        className="ref-tool-approval-btn ref-tool-approval-btn--allow"
        title={
          sessionScope
            ? t('agent.toolApproval.allowSessionScope')
            : t('agent.toolApproval.allowOnce')
        }
        disabled={actionsDisabled}
        onClick={() => runAction(() => onAllow(sessionScope ? 'session' : undefined))}
      >
        {allowLabel}
        <span className={SCOPE_CHIP_CLASS}>
          {sessionScope
            ? t('agent.toolApproval.scopeSession')
            : t('agent.toolApproval.scopeOnce')}
        </span>
      </button>
      {allowAlwaysLabel && onAllowAlways ? (
        <button
          type="button"
          className="ref-tool-approval-btn ref-tool-approval-btn--allow-always"
          title={t('agent.toolApproval.allowAlwaysHint')}
          disabled={actionsDisabled}
          onClick={() => runAction(onAllowAlways)}
        >
          {allowAlwaysLabel}
          <span className={SCOPE_CHIP_CLASS}>{t('agent.toolApproval.scopeAlways')}</span>
        </button>
      ) : null}
      <button
        ref={denyButtonRef}
        type="button"
        className={`ref-tool-approval-btn ${
          denyAndSend ? 'ref-tool-approval-btn--deny-primary' : 'ref-tool-approval-btn--deny'
        }`}
        disabled={actionsDisabled}
        onClick={() => {
          if (denyAndSend && onDenyWithMessage) {
            runAction(() => onDenyWithMessage(draft.trim()));
            return;
          }
          runAction(onDeny);
        }}
      >
        {denyAndSend ? denyAndSendLabel : denyLabel}
      </button>
    </div>
  );
}
