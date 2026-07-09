import React, { useMemo } from 'react';
import { Cascader as AntCascader } from 'antd';
import { BaseOptionType, CascaderAutoProps, CascaderRef } from 'antd/es/cascader';
import { createGlobalStyle } from 'styled-components';
import { Color } from '../../../styles/Color';

type NewCascaderProps = React.PropsWithChildren<
  CascaderAutoProps<BaseOptionType, keyof BaseOptionType>
> & {
  ref?: React.Ref<CascaderRef>;
};

export const Cascader = ({ value, ...rest }: NewCascaderProps) => {
  const transformValue = useMemo(() => {
    if (typeof value === 'string') {
      return `${value}`.split(',');
    }
    return value;
  }, [value]);

  const cascaderNode = useMemo(() => {
    if (rest.multiple) {
      return (
        <AntCascader
          {...rest}
          multiple
          value={transformValue as string[][] | number[][] | undefined}
        />
      );
    }

    return (
      <AntCascader
        {...rest}
        multiple={false}
        value={transformValue as string[] | number[] | undefined}
      />
    );
  }, [rest, transformValue]);

  return (
    <>
      <GlobalCascaderStyle />
      {cascaderNode}
    </>
  );
};

const GlobalCascaderStyle = createGlobalStyle`
  .ant-select:not(.ant-select-customize-input) {
    .ant-select-selector {
    background-color: ${Color.CardBg};
    border: 1px solid ${Color.InputBorder};
  }

  .ant-cascader-dropdown {
    width: 100%;
    min-width: 300px !important;
  }

  .ant-cascader-menu {
    height: 300px;
    min-width: 150px;

    &::-webkit-scrollbar {
      width: 5px;
      height: 5px;
    }

    &::-webkit-scrollbar-track {
      border-radius: 5px;
      background-color: ${Color.WhiteBg};
    }

    &::-webkit-scrollbar-thumb {
      border-radius: 5px;
      background-color: ${Color.BorderBackground};
    }
  }
}
`;
