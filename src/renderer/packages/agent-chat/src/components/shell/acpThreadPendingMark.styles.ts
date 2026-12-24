// info ACP 会话行待确认标记样式（T25）：warn 描边小 pill

import styled from 'styled-components';
import { Color } from '../../vendor/renderer/packages/ide/src/styles/Color';
import { FontSize } from '../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../vendor/renderer/packages/ide/src/styles/FontWeight';
import { Radius } from '../../vendor/renderer/packages/ide/src/styles/Radius';
import { Spacing } from '../../vendor/renderer/packages/ide/src/styles/Spacing';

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
