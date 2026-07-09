import React from 'react';
import { Switch as AntdSwitch, SwitchProps } from 'antd';
import { createGlobalStyle } from 'styled-components';

const GlobalSwitchStyle = createGlobalStyle`
  .ant-switch {
    background: #ccc;
    &.ant-select-disabled {
      background: #ccc;
    }

    &:hover:not(.ant-switch-disabled) {
      background: #ccc;
    }

    &:hover {
      background: #ccc;
    }
  }
`;

export const Switch = (props: SwitchProps = {}) => {
  return (
    <>
      <GlobalSwitchStyle />
      <AntdSwitch {...props} />
    </>
  );
};
