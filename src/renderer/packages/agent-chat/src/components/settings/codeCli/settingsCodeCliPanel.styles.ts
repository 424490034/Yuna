// info 编码 CLI 设置面板外壳补充样式（下载源设置入口条；列表/搜索复用 ref-settings-* 既有类名）
import styled from 'styled-components';
import { FontSize } from '../../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../../vendor/renderer/packages/ide/src/styles/FontWeight';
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

// info 已固定工具快捷区（点击展开并滚动到对应折叠项）
export const PinnedArea = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px solid ${codeCliTheme.borderDefault};
  border-radius: ${codeCliTheme.radiusCard};
  background: ${codeCliTheme.bgSurface};
`;

// info 固定区标题
export const PinnedAreaLabel = styled.span`
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: ${codeCliTheme.textSecondary};
`;

// info 固定项快捷按钮
export const PinnedChip = styled.button<{ $active?: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border: 1px solid ${({ $active }) => ($active ? codeCliTheme.accent : codeCliTheme.borderDefault)};
  border-radius: 999px;
  background: transparent;
  font-size: ${FontSize.XSmall};
  color: ${codeCliTheme.textPrimary};
  cursor: pointer;

  &:hover {
    border-color: ${codeCliTheme.accent};
  }
`;

// info 折叠项头部行（摘要按钮 + 固定开关并排）
export const AccordionHeadRow = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;

  & > .ref-settings-provider-summary {
    flex: 1;
    min-width: 0;
  }
`;

// info 折叠项固定开关
export const PinToggle = styled.button<{ $active?: boolean }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 26px;
  height: 26px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: ${({ $active }) => ($active ? codeCliTheme.textPrimary : codeCliTheme.textSecondary)};
  opacity: ${({ $active }) => ($active ? 1 : 0.55)};
  cursor: pointer;

  &:hover {
    opacity: 1;
    background: ${codeCliTheme.bgHover};
  }
`;
