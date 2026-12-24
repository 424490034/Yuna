// info cfg:// 设置写审批卡（三键：允许一次 / 本会话允许 / 拒绝）
import styled from 'styled-components';
import { FontSize } from '../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../vendor/renderer/packages/ide/src/styles/FontWeight';
import { Radius } from '../../vendor/renderer/packages/ide/src/styles/Radius';
import { Spacing } from '../../vendor/renderer/packages/ide/src/styles/Spacing';
import { useI18n } from '../../i18n';

// info cfg 审批三态（once/session/deny；前端不产生 timeout）
export type CfgApprovalDecision = 'once' | 'session' | 'deny';

// info 审批卡载荷
export type CfgApprovalPayload = {
  // info 审批 id（回执关联键）
  approvalId: string;
  // info 设置项点分 id
  path: string;
  // info 原值（已格式化）
  previous: string;
  // info 新值（已格式化）
  value: string;
  // info 是否持久化
  save: boolean;
  // info 更高优先级层提示
  shadowedBy?: string;
};

// info 卡容器
const Card = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.SM};
  padding: ${Spacing.SM};
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Large};
  background: var(--void-bg-2);
`;

// info 卡头（标题 + 作用域徽标）
const Head = styled.div`
  display: flex;
  align-items: center;
  gap: ${Spacing.SM};
`;

// info 卡标题
const Title = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: var(--void-fg-0);
`;

// info 作用域徽标（持久保存 / 仅本会话）
const Badge = styled.span<{ $save: boolean }>`
  padding: 0 ${Spacing.XS};
  border-radius: ${Radius.Small};
  font-size: ${FontSize.XSmall};
  color: ${(props) => (props.$save ? 'var(--void-accent)' : 'var(--void-fg-2)')};
  border: 1px solid ${(props) => (props.$save ? 'var(--void-accent)' : 'var(--void-border-soft)')};
`;

// info 变更详情行（path: previous → value）
const Detail = styled.div`
  font-family: monospace;
  font-size: ${FontSize.Small};
  color: var(--void-fg-1);
  word-break: break-all;
`;

// info 高优先级层提示
const Shadowed = styled.div`
  font-size: ${FontSize.XSmall};
  color: var(--void-status-warning);
`;

// info 操作按钮行
const Actions = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: ${Spacing.SM};
`;

// info 操作按钮（primary=默认高亮）
const Button = styled.button<{ $primary?: boolean }>`
  padding: ${Spacing.XS} ${Spacing.MD};
  border-radius: ${Radius.Medium};
  font-size: ${FontSize.Small};
  cursor: pointer;
  border: 1px solid ${(props) => (props.$primary ? 'var(--void-accent)' : 'var(--void-border-soft)')};
  background: ${(props) => (props.$primary ? 'var(--void-accent)' : 'transparent')};
  color: ${(props) => (props.$primary ? 'var(--void-bg-0)' : 'var(--void-fg-0)')};

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

// info 卡属性
type Props = {
  // info 载荷（空不渲染）
  payload: CfgApprovalPayload | null;
  // info 决策回调
  onDecision: (decision: CfgApprovalDecision) => void;
  // info 请求期间 loading（禁用全部按钮）
  loading?: boolean;
};

/** cfg 设置写审批卡：默认高亮「允许一次」，请求期间禁用全部按钮 */
export function CfgApprovalCard({ payload, onDecision, loading }: Props) {
  const { t } = useI18n();
  if (!payload) {
    return null;
  }
  return (
    <Card role="region" aria-label={t('agent.cfgApproval.title')}>
      <Head>
        <Title>{t('agent.cfgApproval.title')}</Title>
        <Badge $save={payload.save}>
          {payload.save ? t('agent.cfgApproval.save') : t('agent.cfgApproval.session')}
        </Badge>
      </Head>
      <Detail>
        {payload.path}: {payload.previous} → {payload.value}
      </Detail>
      {payload.shadowedBy ? (
        <Shadowed>{t('agent.cfgApproval.shadowed', { layer: payload.shadowedBy })}</Shadowed>
      ) : null}
      <Actions>
        <Button type="button" disabled={loading} onClick={() => onDecision('deny')}>
          {t('agent.cfgApproval.deny')}
        </Button>
        <Button type="button" disabled={loading} onClick={() => onDecision('session')}>
          {t('agent.cfgApproval.allowSession')}
        </Button>
        <Button type="button" $primary disabled={loading} onClick={() => onDecision('once')}>
          {t('agent.cfgApproval.allowOnce')}
        </Button>
      </Actions>
    </Card>
  );
}
