// info 编码 CLI 面板 ACP 区块样式（复用 codeCliTheme token，与 InstallSettingsBar 同构）

import styled from 'styled-components';
import { FontSize } from '../../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../../vendor/renderer/packages/ide/src/styles/FontWeight';
import { codeCliTheme } from './codeCliTheme';

// info ACP 区块容器（与下载源设置入口条同构）
export const AcpSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 12px;
  padding: 12px 16px;
  border: 1px solid ${codeCliTheme.borderDefault};
  border-radius: ${codeCliTheme.radiusCard};
  background: ${codeCliTheme.bgSurface};
`;

// info 单行（标题描述 + 开关横向排列）
export const AcpRow = styled.div<{ $sub?: boolean }>`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  ${(props) => (props.$sub ? `margin-left: 16px;` : '')}
`;

// info 文案区（纵向）
export const AcpCopy = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
`;

// info 行标题
export const AcpTitle = styled.span<{ $sub?: boolean }>`
  font-size: ${FontSize.Small};
  font-weight: ${(props) => (props.$sub ? FontWeight.Regular : FontWeight.Medium)};
  color: ${codeCliTheme.textPrimary};
`;

// info 行描述
export const AcpDesc = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${codeCliTheme.textSecondary};
`;
