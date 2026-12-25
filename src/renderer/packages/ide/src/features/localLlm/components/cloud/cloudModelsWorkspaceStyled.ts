/**
 * 云端模型选择页样式：卡片摘要、使用范围与按提供商分组的模型行。
 */
import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { PlinthCard } from '../plinth/plinthPage.styles';

// 顶部两栏摘要
export const HeroGrid = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(300px, 0.9fr);
  gap: 16px;

  @media (max-width: 1080px) {
    grid-template-columns: 1fr;
  }
`;

// 已选模型摘要主卡
export const SummaryCard = styled(PlinthCard)`
  gap: 16px;
  background: ${theme.overlay};
`;

// 摘要顶部标签
export const SummaryLabel = styled.div`
  color: ${theme.textSecondary};
  font-size: var(--void-font-size-xs);
  font-weight: 600;
  letter-spacing: 0.04em;
`;

// 摘要大号数字
export const SummaryNumber = styled.div`
  color: ${theme.textPrimary};
  font-size: 46px;
  font-weight: 700;
  line-height: 1;
  font-variant-numeric: tabular-nums;
`;

// 摘要说明
export const SummaryText = styled.p`
  margin: 0;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.6;
`;

// 摘要计数行
export const CountRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
`;

// 单个计数
export const CountItem = styled.div`
  flex: 1;
  min-width: 104px;
  padding: 12px 14px;
  border: 1px solid ${theme.borderSoft};
  border-radius: 16px;
  background: ${theme.panel};
`;

// 计数数字
export const CountValue = styled.div`
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-md);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
`;

// 计数标签
export const CountLabel = styled.div`
  margin-top: 3px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 使用范围卡片
export const ScopeCard = styled(PlinthCard)`
  gap: 12px;
`;

// 使用范围标题
export const ScopeTitle = styled.div`
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-md);
  font-weight: 600;
`;

// 使用范围列表
export const ScopeList = styled.ul`
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
  color: ${theme.textSecondary};
  font-size: var(--void-font-size-xs);
  line-height: 1.6;

  li {
    display: flex;
    align-items: flex-start;
    gap: 8px;
  }

  li::before {
    content: '';
    width: 5px;
    height: 5px;
    margin-top: 7px;
    flex-shrink: 0;
    border-radius: 50%;
    background: ${theme.accent};
  }
`;

// 提供商卡片列表
export const ProviderStack = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

// 提供商卡片
export const ProviderCard = styled(PlinthCard)`
  gap: 14px;
`;

// 提供商头部
export const ProviderHead = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
`;

// 提供商标题文字块
export const ProviderIdentity = styled.div`
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
`;

// 提供商名称
export const ProviderName = styled.div`
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-md);
  font-weight: 600;
  overflow-wrap: anywhere;
`;

// 提供商标识
export const ProviderMeta = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  overflow-wrap: anywhere;
`;

// 模型行列表
export const ModelList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// 模型选择行：控件在左，文字在右
export const ModelRow = styled.label<{ $disabled: boolean }>`
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid ${({ $disabled }) => ($disabled ? theme.borderSoft : theme.border)};
  border-radius: 16px;
  background: ${({ $disabled }) => ($disabled ? theme.background : theme.panel)};
  opacity: ${({ $disabled }) => ($disabled ? 0.7 : 1)};
  cursor: ${({ $disabled }) => ($disabled ? 'not-allowed' : 'pointer')};
`;

// 模型文字块
export const ModelBody = styled.span`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
`;

// 模型显示名
export const ModelName = styled.span`
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
  font-weight: 600;
  overflow-wrap: anywhere;
`;

// 模型请求名
export const RequestName = styled.span`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  font-family: var(--void-mono-font-family);
  overflow-wrap: anywhere;
`;

// 不可用原因
export const Reason = styled.span`
  color: ${theme.warning};
  font-size: var(--void-font-size-xs);
  line-height: 1.5;
`;

// 模型状态
export const StateWrap = styled.span`
  flex-shrink: 0;
`;

// 空状态卡片
export const EmptyCard = styled(PlinthCard)`
  align-items: center;
  text-align: center;
  gap: 8px;
  padding: 40px 20px;
`;

// 空状态标题
export const EmptyTitle = styled.div`
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-md);
  font-weight: 600;
`;

// 空状态说明
export const EmptyText = styled.div`
  max-width: 540px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.6;
`;

// 错误条操作区
export const ErrorActions = styled.div`
  margin-left: auto;
`;
