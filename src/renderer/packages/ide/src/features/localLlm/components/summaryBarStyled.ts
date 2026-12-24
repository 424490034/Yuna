/**
 * SummaryBar 的样式组件。
 */

import styled from 'styled-components';
import { Chip } from './localLlm.styles';
import { ChipPill } from '../theme/plinthShell.styles';

// 可截断的硬件标签
export const TruncatedChip = styled(Chip)`
  display: inline-block;
  max-width: 340px;
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: bottom;
`;

// 硬件信息胶囊：可截断
export const HardwareChip = styled(ChipPill)`
  max-width: 340px;
  overflow: hidden;
  text-overflow: ellipsis;
  display: inline-block;
  line-height: 28px;
`;
