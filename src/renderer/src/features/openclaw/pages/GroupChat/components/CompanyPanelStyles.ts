/**
 * 公司管理面板样式
 * 右侧抽屉容器，包含公司列表、搜索、创建按钮等样式
 */
import styled, { keyframes } from 'styled-components';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';

/* 面板滑入动画 */
const panelSlideIn = keyframes`
  0% { opacity: 0; transform: translateX(20px); }
  100% { opacity: 1; transform: translateX(0); }
`;

/* 卡片入场动画 */
const cardEnter = keyframes`
  0% { opacity: 0; transform: translateY(8px) scale(0.97); }
  100% { opacity: 1; transform: translateY(0) scale(1); }
`;

/* 公司管理面板容器 */
export const CompanyPanelWrapper = styled.aside<{ $visible: boolean }>`
  width: ${(props) => (props.$visible ? '320px' : '0px')};
  height: 100%;
  background: hsl(var(--card));
  border-left: 1px solid hsl(var(--border));
  overflow: hidden;
  flex-shrink: 0;
  transition: width 0.3s ease-out;
  animation: ${panelSlideIn} 0.3s ease-out;
`;

/* 面板内容容器 */
export const CompanyPanelContent = styled.div`
  width: 320px;
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: 16px;
`;

/* 面板标题栏 */
export const CompanyPanelHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
`;

/* 面板标题 */
export const CompanyPanelTitle = styled.h3`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: hsl(var(--foreground));
  margin: 0;
`;

/* 搜索栏容器 */
export const SearchBarWrapper = styled.div`
  margin-bottom: 12px;
`;

/* 状态摘要条 */
export const StatusSummary = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 12px;
  border-radius: 10px;
  background: hsl(var(--muted));
  margin-bottom: 12px;
  font-size: ${FontSize.XSmall};
`;

/* 状态摘要项 */
export const StatusItem = styled.span`
  display: flex;
  align-items: center;
  gap: 4px;
  color: hsl(var(--foreground));
`;

/* 状态圆点 */
export const StatusDot = styled.span<{ $color: string }>`
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: ${(props) => props.$color};
  flex-shrink: 0;
`;

/* 公司列表滚动容器 */
export const CompanyListScroll = styled.div`
  flex: 1;
  overflow-y: auto;
  padding-right: 4px;

  &::-webkit-scrollbar {
    width: 4px;
  }

  &::-webkit-scrollbar-thumb {
    background: hsl(var(--border));
    border-radius: 2px;
  }
`;

/* 公司卡片容器 */
export const CompanyCardWrapper = styled.div<{
  $active: boolean;
  $index: number;
}>`
  padding: 12px 16px;
  border-radius: 10px;
  border: 1px solid
    ${(props) =>
      props.$active ? 'hsl(var(--primary))' : 'hsl(var(--border))'};
  background: ${(props) =>
    props.$active ? 'hsl(var(--primary) / 0.08)' : 'hsl(var(--card))'};
  cursor: pointer;
  margin-bottom: 8px;
  transition:
    background var(--duration-fast) var(--ease-out),
    border-color var(--duration-fast) var(--ease-out);
  animation: ${cardEnter} 0.2s ease-out;
  animation-delay: ${(props) => props.$index * 50}ms;
  animation-fill-mode: backwards;

  &:hover {
    border-color: hsl(var(--primary));
  }
`;

/* 卡片头部 */
export const CardHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
`;

/* 公司图标 */
export const CompanyIcon = styled.span`
  font-size: 24px;
`;

/* 公司名称 */
export const CompanyName = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: hsl(var(--foreground));
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 状态标签 */
export const StatusTag = styled.span<{ $color: string }>`
  font-size: ${FontSize.XSmall};
  color: ${(props) => props.$color};
  padding: 1px 6px;
  border-radius: 4px;
  background: ${(props) => props.$color}15;
`;

/* 公司描述 */
export const CompanyDesc = styled.p`
  font-size: ${FontSize.Small};
  color: hsl(var(--muted-foreground));
  margin: 4px 0 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 卡片底部 */
export const CardFooter = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 8px;
`;

/* 协作模式标签 */
export const ModeTag = styled.span`
  font-size: ${FontSize.XSmall};
  color: hsl(var(--muted-foreground));
`;

/* 操作按钮行 */
export const ActionRow = styled.div`
  display: flex;
  gap: 8px;
`;

/* 空状态 */
export const EmptyCompanyState = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 40px 0;
  color: hsl(var(--muted-foreground));
`;

/* 空状态图标 */
export const EmptyIcon = styled.div`
  font-size: 36px;
  margin-bottom: 12px;
  color: hsl(var(--border));
`;

/* 空状态文案 */
export const EmptyText = styled.p`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Regular};
  color: hsl(var(--muted-foreground));
  margin: 0;
`;

/* 空状态子文案 */
export const EmptySubText = styled.p`
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Regular};
  color: hsl(var(--muted-foreground));
  margin: 4px 0 0;
  opacity: 0.7;
`;

/* 角色管理区域分隔线 */
export const RoleSectionDivider = styled.div`
  height: 1px;
  background: hsl(var(--border));
  margin: 12px 0;
`;

/* 角色管理区域标题栏 */
export const RoleSectionHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
`;

/* 角色管理区域标题 */
export const RoleSectionTitle = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: hsl(var(--foreground));
`;

/* 角色列表区域 */
export const RoleListArea = styled.div`
  flex: 1;
  overflow-y: auto;
  min-height: 0;

  &::-webkit-scrollbar {
    width: 4px;
  }

  &::-webkit-scrollbar-thumb {
    background: hsl(var(--border));
    border-radius: 2px;
  }
`;

/* 角色条目 */
export const RoleItem = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.15s ease;

  &:hover {
    background: hsl(var(--muted));
  }
`;

/* 角色条目图标 */
export const RoleItemIcon = styled.span`
  font-size: 20px;
  flex-shrink: 0;
`;

/* 角色条目信息 */
export const RoleItemInfo = styled.div`
  flex: 1;
  min-width: 0;
`;

/* 角色条目名称 */
export const RoleItemName = styled.div`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: hsl(var(--foreground));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 角色条目描述 */
export const RoleItemDesc = styled.div`
  font-size: 11px;
  color: hsl(var(--muted-foreground));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 角色空状态 */
export const EmptyRoleState = styled.div`
  text-align: center;
  padding: 16px 0;
  font-size: ${FontSize.XSmall};
  color: hsl(var(--muted-foreground));
`;
