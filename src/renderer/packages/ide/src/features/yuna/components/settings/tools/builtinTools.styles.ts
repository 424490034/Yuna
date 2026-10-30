// info 内置工具设置面板样式（主题令牌透传，亮暗自动响应；禁止硬编码颜色）
import styled from 'styled-components';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { codeCliTheme } from '../codeCli/codeCliTheme';

// info 面板容器
export const PanelRoot = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

// info 面板引导文案
export const PanelLead = styled.p`
  margin: 0;
  font-size: ${FontSize.Small};
  color: ${codeCliTheme.textSecondary};
`;

// info 工具卡片列表容器
export const CardList = styled.ul`
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
`;

// info 工具卡片（可点击展开）
export const CardItem = styled.li`
  border: 1px solid ${codeCliTheme.borderDefault};
  border-radius: ${codeCliTheme.radiusCard};
  background: ${codeCliTheme.bgSurface};
  overflow: hidden;
`;

// info 卡片头（点击展开/收起）
export const CardHead = styled.button`
  appearance: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  padding: 12px 16px;
  border: none;
  background: transparent;
  cursor: pointer;
  text-align: left;

  &:hover {
    background: ${codeCliTheme.bgHover};
  }
`;

// info 卡片头文案区（名称 + 描述）
export const CardHeadText = styled.span`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1;
`;

// info 工具名称行（展示名 + 状态徽标）
export const CardTitleRow = styled.span`
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${codeCliTheme.textPrimary};
`;

// info 工具描述
export const CardDesc = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${codeCliTheme.textSecondary};
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
`;

// info 展开体容器（内联展开配置区）
export const CardBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 4px 16px 14px;
  border-top: 1px solid ${codeCliTheme.borderDefault};
`;

// info 展开体字段行（标签 + 只读值/说明）
export const BodyField = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

// info 字段标签
export const FieldLabel = styled.span`
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: ${codeCliTheme.textSecondary};
`;

// info 字段值（敏感值脱敏展示）
export const FieldValue = styled.span`
  font-size: ${FontSize.Small};
  color: ${codeCliTheme.textPrimary};
  font-family: ${codeCliTheme.fontMono};
  word-break: break-all;
`;

// info 展开体底部操作行（编辑按钮/启用开关）
export const BodyActions = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
`;

// info 状态徽标（已启用/未启用）
export const StatusBadge = styled.span<{ $on: boolean }>`
  flex-shrink: 0;
  font-size: ${FontSize.XXSmall};
  font-weight: ${FontWeight.Medium};
  padding: 1px 8px;
  border-radius: 999px;
  color: ${(props) => (props.$on ? codeCliTheme.success : codeCliTheme.textSecondary)};
  background: ${(props) => (props.$on ? codeCliTheme.successSoft : codeCliTheme.tintSoft)};
`;

// info 卡片内联错误提示（后端引导文案）
export const InlineError = styled.p`
  margin: 0;
  padding: 8px 10px;
  border-radius: 8px;
  font-size: ${FontSize.XSmall};
  color: ${codeCliTheme.danger};
  background: ${codeCliTheme.dangerSoft};
  word-break: break-all;
`;

// info 加载/空态占位
export const EmptyHint = styled.p`
  margin: 0;
  font-size: ${FontSize.Small};
  color: ${codeCliTheme.textSecondary};
`;
