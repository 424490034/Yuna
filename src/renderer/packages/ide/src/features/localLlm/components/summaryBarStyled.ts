/**
 * SummaryBar 的样式组件。
 */

import styled from 'styled-components';
import { Chip } from './localLlm.styles';

// 可截断的硬件标签
export const TruncatedChip = styled(Chip)`
  display: inline-block;
  max-width: 340px;
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: bottom;
`;
