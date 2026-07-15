// info TokenMetrics 样式定义 - 指标容器/指标项/分隔符
import styled from 'styled-components';
// 颜色常量
import { Color } from '../../../../../../styles/Color';
// 字体大小常量
import { FontSize } from '../../../../../../styles/FontSize';

/** 指标容器 - 紧凑行内展示 */
export const MetricsContainer = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
`;

/** 单个指标项 */
export const MetricItem = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
  white-space: nowrap;
`;

/** 指标标签 */
export const MetricLabel = styled.span`
  color: ${Color.TextDesc};
`;

/** 指标值 */
export const MetricValue = styled.span`
  color: ${Color.TextSecondary};
  font-variant-numeric: tabular-nums;
`;

/** 分隔符 */
export const MetricSeparator = styled.span`
  color: ${Color.TextDesc};
  font-size: ${FontSize.XSmall};
`;
