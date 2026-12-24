/**
 * 参考工作台通用页面样式基元：页头、24px 圆角卡、双栏/网格分栏与提示条。
 * 所有视觉值均取自主题令牌，明暗切换保持一致。
 */
import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { Eyebrow, ViewTitle } from '../../theme/plinthShell.styles';

// 全宽留白画布（纵向滚动）
export const PageCanvas = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 14px 24px 26px;
  background: ${theme.background};
  scrollbar-width: thin;
`;

// 页头：左侧标题文字块 + 右侧操作区
export const PageHeader = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
`;

// 标题文字组
export const HeadTitleBox = styled.div`
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
`;

// 副标题说明
export const MetaLine = styled.p`
  margin: 0;
  font-size: 13px;
  line-height: 1.55;
  color: ${theme.textMuted};
`;

// 页头右侧按钮组
export const HeadActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;

  .ant-btn-round {
    min-height: 34px;
  }
`;

// 24px 圆角浮起卡片（支持跨整行）
export const PlinthCard = styled.section<{ $span?: boolean }>`
  grid-column: ${({ $span }) => ($span ? '1 / -1' : 'auto')};
  border: 1px solid ${theme.border};
  border-radius: 24px;
  background: ${theme.panel};
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;

  > strong {
    font-size: 15px;
    font-weight: 600;
    color: ${theme.textPrimary};
  }
`;

// 卡片标题行
export const CardHead = styled.header`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;

  h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    color: ${theme.textPrimary};
  }
`;

// 双列/自定义网格
export const CardGrid = styled.div<{ $template?: string }>`
  display: grid;
  grid-template-columns: ${({ $template }) => $template ?? 'repeat(2, minmax(0, 1fr))'};
  gap: 16px;
  align-items: start;

  @media (max-width: 1080px) {
    grid-template-columns: 1fr;
  }
`;

// 纵向堆叠子列
export const SideStack = styled.div`
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
`;

// 参考版对话/双栏主副布局（主区占约 2.2 份）
export const SplitMainSide = styled.div`
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 2.2fr) minmax(290px, 1fr);
  gap: 16px;
  padding: 2px 22px 18px;

  @media (max-width: 1080px) {
    grid-template-columns: 1fr;
    overflow-y: auto;
  }
`;

// 圆角提示条（对应参考 notice）
export const NoticeBar = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 9px 14px;
  border-radius: 16px;
  background: ${theme.overlay};
  font-size: 12.5px;
  line-height: 1.55;
  color: ${theme.textSecondary};
`;

// 键值信息格（参考 stat-grid）
export const StatGrid = styled.dl`
  margin: 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 10px 16px;

  > div {
    padding: 10px 12px;
    border-radius: 14px;
    background: ${theme.overlay};
  }

  dt {
    font-size: 12px;
    color: ${theme.textMuted};
    margin-bottom: 2px;
  }

  dd {
    margin: 0;
    font-size: 13px;
    color: ${theme.textPrimary};
    font-weight: 500;
    word-break: break-all;
  }
`;

export { Eyebrow, ViewTitle };
