import { Select as AntdSelect, SelectProps } from 'antd';
import { BaseOptionType, DefaultOptionType } from 'antd/es/select';
import React from 'react';
import { createGlobalStyle } from 'styled-components';

const GlobalSelectStyle = createGlobalStyle`
  .ant-select:not(.ant-select-customize-input) {
    background: #f7f8fd;

    &.ant-select-disabled {
      background: #f2f2f5;
    }
  }
`;

export const Options = AntdSelect.Option;

export function Select<
  ValueType = never,
  OptionType extends BaseOptionType | DefaultOptionType = DefaultOptionType
>(props: SelectProps<ValueType, OptionType>) {
  const { style = {} } = props;

  return (
    <>
      <GlobalSelectStyle />
      <AntdSelect
        allowClear
        bordered={false}
        getPopupContainer={(triggerNode) => triggerNode.parentElement}
        {...props}
        style={{
          ...style,
          borderRadius: 4,
          color: '#232630',
        }}
      />
    </>
  );
}
