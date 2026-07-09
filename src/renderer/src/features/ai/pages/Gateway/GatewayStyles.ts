/**
 * Gateway API 网关管理页面样式
 * 使用 styled-components
 */
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

/* 页面容器 */
export const PageContainer = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 24px;
  overflow: hidden;
`;

/* 页面头部 */
export const Header = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 24px;
  flex-shrink: 0;
`;

/* 标题 */
export const Title = styled.h2`
  font-size: ${FontSize.XXXLarge};
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextPrimary};
  margin: 0;
`;

/* 操作按钮区域 */
export const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
`;

/* 内容区域 */
export const Content = styled.div`
  flex: 1;
  overflow-y: auto;
  min-height: 0;
`;

/* 区块 */
export const Section = styled.div`
  margin-bottom: 32px;
`;

/* 区块标题 */
export const SectionTitle = styled.h3`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextPrimary};
  margin: 0 0 16px 0;
`;

/* 表格容器 */
export const TableWrapper = styled.div`
  background: ${Color.WhiteBg};
  border-radius: 12px;
  border: 1px solid ${Color.BorderColor};
  overflow: hidden;
`;

/* 表格头部 */
export const TableHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px;
  border-bottom: 1px solid ${Color.BorderColor};
`;

/* 表格标题 */
export const TableTitle = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextPrimary};
`;

/* 标签 */
export const Tag = styled.span<{ $color?: string }>`
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: ${FontSize.XSmall};
  background: ${({ $color }) => $color || Color.PrimaryLight};
  color: ${({ $color }) => $color || Color.Primary};
`;

/* 代码块 */
export const CodeBlock = styled.code`
  display: inline-block;
  padding: 4px 8px;
  border-radius: 4px;
  background: ${Color.Background};
  font-size: ${FontSize.Small};
  color: ${Color.TextPrimary};
  font-family: monospace;
  cursor: pointer;
  border: 1px solid ${Color.BorderColor};

  &:hover {
    border-color: ${Color.Primary};
  }
`;

/* 用量统计卡片 */
export const StatsGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 16px;
  margin-bottom: 24px;
`;

/* 统计卡片 */
export const StatCard = styled.div`
  padding: 20px;
  border-radius: 12px;
  border: 1px solid ${Color.BorderColor};
  background: ${Color.WhiteBg};
`;

/* 统计标签 */
export const StatLabel = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
  margin-bottom: 8px;
`;

/* 统计数值 */
export const StatValue = styled.div`
  font-size: ${FontSize.XXXLarge};
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextPrimary};
`;

/* 统计单位 */
export const StatUnit = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Regular};
  color: ${Color.TextDesc};
  margin-left: 4px;
`;

/* 加载容器 */
export const LoadingContainer = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
`;

/* 空状态 */
export const EmptyState = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 60px 0;
  color: ${Color.TextDesc};
  font-size: ${FontSize.Medium};
`;

/* 复制提示 */
export const CopyHint = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.Primary};
  margin-left: 8px;
  cursor: pointer;
`;

/* Tab 内容区 */
export const TabContent = styled.div`
  padding: 0;
`;

/* Modal 内容容器：components/Modal body 强制 align-items:center，内容需 width:100% 才能正常铺满 */
/* 固定最大高度 500px，内容超出时滚动，避免溢出窗口 */
export const ModalContentWrapper = styled.div`
  width: 100%;
  display: flex;
  flex-direction: column;
  max-height: 500px;
  overflow-y: auto;
`;
