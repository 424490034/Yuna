import styled from 'styled-components';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { Color } from '../../../../../styles/Color';
import { RangePicker } from '../../../../../components/Form/DatePicker/RangePicker';

export const StyledHeaderWrapper = styled.div`
  height: 50px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 24px;
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Regular};
`;

export const StyledTitleWrapper = styled.div`
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: ${Color.TextPrimary};
`;

export const StyledRangePicker = styled(RangePicker)`
  margin-right: 10px;
  max-width: 200px;
  padding: 4px 12px;

  .ant-picker-input {
    input {
      font-size: ${FontSize.Small};
      height: 16px;
      line-height: 16px;
      color: ${Color.TextDarkGray};
    }
  }
`;
