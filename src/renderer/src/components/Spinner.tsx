import { Spin, SpinProps } from 'antd';
import React, { ReactElement } from 'react';
import { CSSProperties } from 'styled-components';

type ToLoadProps = {
  children?: ReactElement<any> | ReactElement<any>[];
  loading?: boolean;
  style?: CSSProperties;
  spinProps?: SpinProps;
};

export const Spinner = ({
  children,
  loading,
  style = {},
  spinProps = {},
}: ToLoadProps) => {
  return (
    <Spin
      {...spinProps}
      spinning={loading}
      style={{
        cursor: loading ? 'wait' : 'default',
        ...style,
      }}
    >
      {children}
    </Spin>
  );
};
