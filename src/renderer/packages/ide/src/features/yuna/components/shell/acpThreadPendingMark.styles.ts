// info ACP 会话行待确认标记样式（T25）：warn 描边小 pill

import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { Radius } from '../../../../styles/Radius';
import { Spacing } from '../../../../styles/Spacing';

// info 待确认 pill（warn 边 + 主文字，不喧宾夺主）
export const PendingMark = styled.span`
  flex: none;
  padding: 1px ${Spacing.XS};
  border: 1px solid ${Color.Warning};
  border-radius: ${Radius.Small};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextPrimary};
  white-space: nowrap;
`;
