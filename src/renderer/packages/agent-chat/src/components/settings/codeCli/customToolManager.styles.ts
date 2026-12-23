// info 自定义工具管理区样式（主题令牌透传，亮暗自动响应；禁止硬编码颜色）
import styled from 'styled-components';
import { Button } from 'antd';
import { FontSize } from '../../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../../vendor/renderer/packages/ide/src/styles/FontWeight';
import { codeCliTheme } from './codeCliTheme';

// info 自定义工具管理区容器（底部与工具折叠列表保持 16px 间距）
export const CustomToolSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 16px;
`;

// info 区标题行（标题 + 操作区预留）
export const SectionHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
`;

// info 区标题
export const SectionTitle = styled.h2`
  margin: 0;
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${codeCliTheme.textPrimary};
`;

// info 工具列表容器
export const ToolList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// info 工具行
export const ToolRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 16px;
  border-radius: 10px;
  background: ${codeCliTheme.bgSurface};
`;

// info 工具行信息区
export const ToolInfo = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
`;

// info 工具名
export const ToolName = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${codeCliTheme.textPrimary};
`;

// info 工具标识（含可选版本）
export const ToolKey = styled.div`
  font-size: ${FontSize.XSmall};
  color: ${codeCliTheme.textSecondary};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 行操作区
export const RowActions = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
`;

// info 空态提示
export const EmptyHint = styled.div`
  padding: 16px 20px;
  border-radius: 10px;
  font-size: ${FontSize.Small};
  color: ${codeCliTheme.textSecondary};
  background: ${codeCliTheme.bgSurface};
`;

// info 添加自定义工具按钮（虚线通栏，沿用添加供应商先例）
export const AddButton = styled(Button)`
  width: 100%;
  height: 44px;
  border-style: dashed;
  border-radius: 12px;
  color: ${codeCliTheme.textSecondary};
`;
