// info ACP 权限内联卡（T25）：挂起权限四选项应答 + epoch 防误答 + 排队渲染
// info 数据源 acpStreamStore 可见草稿 pendingPermissions（permission_pending 推送 + STATE 恢复）

import { memo, useCallback, useMemo, useState } from 'react';
import { App } from 'antd';
import { getAcpVisibleThreadId, useAcpVisibleDraft } from '../../utils/acpStreamStore';
import type { PendingPermission } from '../../../../../../../../shared/types/codeCliAcp';
import { useCodeCliAcpPermissionConfirm } from '../../apis/codeCliAcp';
import { useI18n } from '../../i18n';
import {
  AnsweredHint,
  CardHead,
  CardTitle,
  KindTag,
  OptionButton,
  OptionRow,
  PermissionCard,
  StaleHint,
  SubjectText,
} from './agentChatAcpPermissionCard.styles';

// info 审批作用域徽标共享类（样式见 features/yuna/styles/index.css）
const SCOPE_CHIP_CLASS = 'ref-approval-scope-chip';

// info 选项语义 → 按钮色调（allow 系实心主色，reject 系描边中性）
function optionTone(kind: string): 'allow' | 'reject' {
  return kind === 'allow_once' || kind === 'allow_always' ? 'allow' : 'reject';
}

// info 选项作用域：单次 / 始终（未知 kind 不显示作用域徽标）
export function resolveAcpPermissionScope(kind: string): 'once' | 'always' | undefined {
  if (kind === 'allow_once' || kind === 'reject_once') {
    return 'once';
  }
  if (kind === 'allow_always' || kind === 'reject_always') {
    return 'always';
  }
  return undefined;
}

// info 选项排序权重：允许在前、拒绝在后，单次优先于始终
function acpPermissionOptionRank(kind: string): number {
  switch (kind) {
    case 'allow_once':
      return 0;
    case 'allow_always':
      return 1;
    case 'reject_once':
      return 2;
    case 'reject_always':
      return 3;
    default:
      return 4;
  }
}

// info 按作用域与允许/拒绝语义稳定排序（同权重保持原始顺序）
export function orderAcpPermissionOptions<T extends { kind: string }>(options: readonly T[]): T[] {
  return options
    .map((option, index) => ({ option, index }))
    .sort((left, right) => {
      const rankDiff =
        acpPermissionOptionRank(left.option.kind) - acpPermissionOptionRank(right.option.kind);
      return rankDiff !== 0 ? rankDiff : left.index - right.index;
    })
    .map((entry) => entry.option);
}

/** 单条权限卡：四选项应答（请求期间禁用 + loading 语义由禁用态承载） */
const PermissionEntry = memo(function PermissionEntry(props: { pending: PendingPermission }) {
  const { t } = useI18n();
  const { message } = App.useApp();
  const { pending } = props;
  // info 应答请求进行中标记（AGENTS 强制 loading：请求期间按钮禁用防重复提交）
  const [answering, setAnswering] = useState(false);
  // info epoch 过期标记（主进程确认失败后提示刷新，卡片随后随推送收敛）
  const [stale, setStale] = useState(false);
  // info 应答送达标记（成功后隐藏选项展示反馈条，卡片随主进程 pending 推送收敛移除）
  const [answered, setAnswered] = useState(false);
  const [, fetchConfirm] = useCodeCliAcpPermissionConfirm();
  // info 选项顺序统一：允许在前、拒绝在后，单次优先于始终
  const orderedOptions = useMemo(
    () => orderAcpPermissionOptions(pending.options),
    [pending.options],
  );

  /** 应答单选项：epoch 随卡片数据下发，主进程校验防误答 */
  const handleAnswer = useCallback(
    (optionId: string) => {
      if (answering || stale || answered) {
        return;
      }
      const threadId = getAcpVisibleThreadId();
      if (!threadId) {
        return;
      }
      setAnswering(true);
      fetchConfirm({ data: { threadId, toolCallId: pending.toolCallId, optionId, epoch: pending.epoch } })
        .then((res) => {
          if (res.data?.data?.error) {
            message.error(res.data.data.error.message || t('agent.acp.permission.answerFailed'));
          } else if (res.data?.data?.ok === false) {
            // info epoch 不匹配（主进程返回 ok:false）：卡片已过期，提示并等待推送收敛
            setStale(true);
          } else {
            // info 应答送达：展示成功反馈，等待主进程 pending 推送收敛
            setAnswered(true);
          }
        })
        .catch(() => {
          message.error(t('agent.acp.permission.answerFailed'));
        })
        .finally(() => setAnswering(false));
    },
    [answering, stale, answered, fetchConfirm, pending.toolCallId, pending.epoch, message, t],
  );

  return (
    <PermissionCard>
      <CardHead>
        <CardTitle>{t('agent.acp.permission.title')}</CardTitle>
        {pending.kind ? <KindTag>{pending.kind}</KindTag> : null}
      </CardHead>
      {pending.subject ? <SubjectText>{pending.subject}</SubjectText> : null}
      {answered ? (
        <AnsweredHint>{t('agent.acp.permission.answered')}</AnsweredHint>
      ) : (
        <OptionRow>
          {orderedOptions.map((opt) => {
            // info 作用域徽标：单次 / 始终；未知 kind 仅展示选项名
            const scope = resolveAcpPermissionScope(opt.kind);
            return (
              <OptionButton
                key={opt.optionId}
                type="button"
                $tone={optionTone(opt.kind)}
                $disabled={answering || stale}
                disabled={answering || stale}
                onClick={() => handleAnswer(opt.optionId)}
              >
                {opt.name}
                {scope ? (
                  <span className={SCOPE_CHIP_CLASS}>
                    {scope === 'always'
                      ? t('agent.acp.permission.scopeAlways')
                      : t('agent.acp.permission.scopeOnce')}
                  </span>
                ) : null}
              </OptionButton>
            );
          })}
        </OptionRow>
      )}
      {stale ? <StaleHint>{t('agent.acp.permission.stale')}</StaleHint> : null}
    </PermissionCard>
  );
});

/** ACP 权限卡组：无挂起权限不渲染；多条排队纵列展示 */
export const AgentChatAcpPermissionCard = memo(function AgentChatAcpPermissionCard() {
  const draft = useAcpVisibleDraft();
  const pending = draft?.pendingPermissions ?? [];
  if (pending.length === 0) {
    return null;
  }
  return (
    <>
      {pending.map((item) => (
        <PermissionEntry key={item.toolCallId} pending={item} />
      ))}
    </>
  );
});
