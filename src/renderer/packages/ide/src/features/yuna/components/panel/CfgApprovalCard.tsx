// info cfg:// 设置写审批卡（三键：允许一次 / 本会话允许 / 拒绝）
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { Radius } from '../../../../styles/Radius';
import { Spacing } from '../../../../styles/Spacing';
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
  padding: ${Spacing.MD};
  border: 1px solid ${Color.BorderColor};
  border-radius: ${Radius.Medium};
  background: ${Color.CardBg};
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
  color: ${Color.TextPrimary};
`;

// info 作用域徽标（持久保存 / 仅本会话）
const Badge = styled.span<{ $save: boolean }>`
  padding: 0 ${Spacing.XS};
  border-radius: ${Radius.Small};
  font-size: ${FontSize.XSmall};
  color: ${(props) => (props.$save ? Color.Primary : Color.TextSecondary)};
  border: 1px solid ${(props) => (props.$save ? Color.Primary : Color.BorderColor)};
`;

// info 变更详情行（path: previous → value）
const Detail = styled.div`
  font-family: monospace;
  font-size: ${FontSize.Small};
  color: ${Color.TextPrimary};
  word-break: break-all;
`;

// info 高优先级层提示
const Shadowed = styled.div`
  font-size: ${FontSize.XSmall};
  color: ${Color.Warning};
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
  border-radius: ${Radius.Small};
  font-size: ${FontSize.Small};
  cursor: pointer;
  border: 1px solid ${(props) => (props.$primary ? Color.Primary : Color.BorderColor)};
  background: ${(props) => (props.$primary ? Color.Primary : 'transparent')};
  color: ${(props) => (props.$primary ? Color.White : Color.TextPrimary)};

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
