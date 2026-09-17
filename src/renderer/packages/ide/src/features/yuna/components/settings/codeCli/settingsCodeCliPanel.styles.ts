// info 编码 CLI 设置面板外壳补充样式（下载源设置入口条；列表/搜索复用 ref-settings-* 既有类名）
import styled from 'styled-components';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { codeCliTheme } from './codeCliTheme';

// info 下载源设置入口条（全局影响所有 CLI 安装下载）
export const InstallSettingsBar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 16px;
  padding: 12px 16px;
  border: 1px solid ${codeCliTheme.borderDefault};
  border-radius: ${codeCliTheme.radiusCard};
  background: ${codeCliTheme.bgSurface};
`;

// info 入口文案区（标题 + 描述纵向排列）
export const InstallSettingsText = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
`;

// info 入口标题
export const InstallSettingsTitle = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: ${codeCliTheme.textPrimary};
`;

// info 入口描述
export const InstallSettingsDesc = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${codeCliTheme.textSecondary};
`;

// info 自定义工具区块与入口条的间距
export const CustomToolArea = styled.div`
  margin-top: 12px;
`;
