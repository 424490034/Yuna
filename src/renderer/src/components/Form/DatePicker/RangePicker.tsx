import { DatePicker as AntdDatePicker } from 'antd';
import styled from 'styled-components';

const { RangePicker: AntdRangePicker } = AntdDatePicker;

export const RangePicker = styled(AntdRangePicker)`
  background: #f7f8fd;
  border-color: #f7f8fd;
  border-radius: 4px;

  &:hover {
    background: #f7f8fd;
  }

  &:focus {
    background: #f7f8fd;
  }

  &[disabled] {
    background: #f7f8fd;
  }
`;
