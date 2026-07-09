import React from 'react';
import { DatePicker as AntdDatePicker, DatePickerProps } from 'antd';
import styled from 'styled-components';

const AntdDatePickerStyle = styled.div`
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

export const DatePicker = (props: DatePickerProps) => {
  const { style = {} } = props;
  return (
    <AntdDatePickerStyle>
      <AntdDatePicker
        {...props}
        style={{
          background: '#f7f8fd',
          borderRadius: 4,
          ...style,
        }}
        className="form-date-picker"
      />
    </AntdDatePickerStyle>
  );
};
