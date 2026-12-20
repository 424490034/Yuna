/**
 * 本地 LLM 管理页共用的页面、门控与顶部区域 styled-components。
 *
 * 颜色、字号、字重与圆角全部引用共享主题令牌，保证明暗主题即时切换。
 */
import styled from 'styled-components';
import { localLlmTheme as theme } from '../theme/localLlmTheme';

// 页面根容器：铺满窗口并允许子区域独立滚动
export const PageRoot = styled.div`
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: ${theme.background};
  color: ${theme.textPrimary};
  font-family: var(--void-ui-font-family);
  font-size: var(--void-font-size-md);
`;

// 门控状态下的居中容器
export const CenterFill = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px;
`;

// 门控状态卡片
export const GateCard = styled.section`
  width: 100%;
  max-width: 520px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  padding: 32px 28px;
  text-align: center;
  background: ${theme.panel};
  border: 1px solid ${theme.border};
  border-radius: var(--void-radius-lg);
  box-shadow: ${theme.shadow};
`;

// 门控状态图标底座
export const GateIcon = styled.span`
  width: 52px;
  height: 52px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--void-radius-lg);
  background: ${theme.selected};
  color: ${theme.accent};

  svg {
    width: 26px;
    height: 26px;
  }
`;

// 门控状态标题
export const GateTitle = styled.h1`
  margin: 0;
  font-size: var(--void-font-size-lg);
  font-weight: var(--void-font-weight-semibold);
  line-height: 1.4;
  color: ${theme.textPrimary};
`;

// 说明正文
export const BodyText = styled.p`
  margin: 0;
  max-width: 420px;
  font-size: var(--void-font-size-sm);
  line-height: 1.6;
  color: ${theme.textSecondary};
`;

// 弱化说明文字
export const MutedText = styled.span`
  font-size: var(--void-font-size-sm);
  line-height: 1.5;
  color: ${theme.textMuted};
`;

// 就绪工作区根容器
export const WorkspaceRoot = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
`;

// 顶部标题与摘要栏
export const TopBar = styled.header`
  display: flex;
  align-items: flex-start;
  gap: 16px;
  padding: 18px 24px 14px;
  border-bottom: 1px solid ${theme.border};
  background: ${theme.background};
`;

// 顶部标题与摘要主体
export const TopBarMain = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

// 页面标题
export const PageTitle = styled.h1`
  margin: 0;
  font-size: var(--void-font-size-lg);
  font-weight: var(--void-font-weight-semibold);
  line-height: 1.35;
  color: ${theme.textPrimary};
`;

// 标题下方的摘要行
export const SummaryLine = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  font-size: var(--void-font-size-sm);
  color: ${theme.textMuted};
`;

// 顶部右侧操作区
export const TopBarActions = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
`;

// 小号状态或信息标签
export const Chip = styled.span<{ $tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger' }>`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: var(--void-pill);
  border: 1px solid ${theme.borderSoft};
  background: ${({ $tone }) =>
    $tone === 'accent'
      ? theme.accentSoft
      : $tone === 'success'
        ? theme.successSoft
        : $tone === 'warning'
          ? theme.warningSoft
          : $tone === 'danger'
            ? theme.dangerSoft
            : theme.overlay};
  color: ${({ $tone }) =>
    $tone === 'accent'
      ? theme.accent
      : $tone === 'success'
        ? theme.success
        : $tone === 'warning'
          ? theme.warning
          : $tone === 'danger'
            ? theme.danger
            : theme.textSecondary};
  font-size: var(--void-font-size-xs);
  font-weight: var(--void-font-weight-medium);
  line-height: 1.5;
  white-space: nowrap;
`;

// 统一失败提示条
export const FailureBanner = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 10px 24px 0;
  padding: 8px 12px;
  border: 1px solid ${theme.border};
  border-radius: var(--void-radius-md);
  background: ${theme.dangerSoft};
  color: ${theme.danger};
  font-size: var(--void-font-size-sm);
  line-height: 1.5;
`;

// 失败提示文案
export const FailureText = styled.span`
  flex: 1;
  min-width: 0;
`;

// 模型库与详情栏的横向布局
export const MainLayout = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
`;

// 左侧模型库列
export const LibraryColumn = styled.div`
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
`;

// 受信分发清单中的可安装版本区块
export const DistributionSection = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  margin-top: 12px;
`;

// 单个可安装版本的横向行
export const DistributionRow = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

// 可安装版本文字
export const DistributionLabel = styled.span`
  color: ${theme.textSecondary};
  font-size: var(--void-font-size-sm);
`;
