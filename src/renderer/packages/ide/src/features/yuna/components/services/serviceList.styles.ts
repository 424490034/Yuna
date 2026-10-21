/**
 * serviceList.styles — 常驻服务列表视图的样式（styled-components + 既有令牌）。
 *
 * 颜色 / 字号 / 字重 / 圆角 / 间距一律取自既有令牌文件，不硬编码色值。
 */

import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { Radius } from '../../../../styles/Radius';
import { Spacing } from '../../../../styles/Spacing';

/** 服务列表容器 */
export const ServiceListRoot = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.XS};
  padding: ${Spacing.XS};
  min-width: 0;
`;

/** 列表标题行 */
export const ServiceListHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${Spacing.XS};
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
`;

/** 空态文案 */
export const ServiceListEmpty = styled.div`
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Regular};
  padding: ${Spacing.XS} 0;
`;

/** 服务条目 */
export const ServiceListItem = styled.div`
  display: flex;
  align-items: center;
  gap: ${Spacing.XS};
  padding: ${Spacing.XS};
  border-radius: ${Radius.Small};
  background: ${Color.CardBg};
  min-width: 0;
`;

/** 状态圆点 */
export const ServiceStateDot = styled.span<{ 'data-tone': 'running' | 'ready' | 'stopped' | 'failed' }>`
  flex-shrink: 0;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: ${(p) =>
    p['data-tone'] === 'failed'
      ? Color.Error
      : p['data-tone'] === 'ready'
        ? Color.Success
        : p['data-tone'] === 'running'
          ? Color.Primary
          : Color.TextSecondary};
`;

/** 服务名 */
export const ServiceName = styled.span`
  color: ${Color.TextPrimary};
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 服务状态描述 */
export const ServiceMeta = styled.span`
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Regular};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 动作按钮组 */
export const ServiceActions = styled.div`
  display: flex;
  align-items: center;
  gap: ${Spacing.XS};
  margin-left: auto;
`;

/** 动作按钮 */
export const ServiceActionButton = styled.button`
  border: 1px solid ${Color.BorderColor};
  background: ${Color.White};
  color: ${Color.TextPrimary};
  border-radius: ${Radius.Small};
  padding: 2px 8px;
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Regular};
  cursor: pointer;

  &:hover:not(:disabled) {
    border-color: ${Color.Primary};
    color: ${Color.Primary};
  }

  &:disabled {
    color: ${Color.TextSecondary};
    cursor: not-allowed;
  }
`;

/** 错误提示 */
export const ServiceErrorText = styled.div`
  color: ${Color.Error};
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Regular};
`;
