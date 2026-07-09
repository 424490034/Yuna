import { Empty as AntdEmpty } from 'antd';
import React from 'react';
import { Color } from '../../styles/Color';

type EmptyProps = {
  title: string;
  desc?: string;
  buttonDisabled?: boolean;
  buttonText?: string;
  suffix?: string;
  onClick?: () => void;
  color?: string;
};

export const Empty = ({
  title,
  desc,
  buttonDisabled,
  buttonText,
  suffix,
  onClick,
  color,
}: EmptyProps) => {
  return (
    <AntdEmpty
      image={AntdEmpty.PRESENTED_IMAGE_SIMPLE}
      description={
        <div
          style={{
            color,
          }}
        >
          <div>{title}</div>
          {desc && <span>{desc}</span>}
          {buttonText && (
            <span
              style={{
                color: !buttonDisabled ? Color.Primary : undefined,
                cursor: !buttonDisabled ? 'pointer' : undefined,
              }}
              onClick={!buttonDisabled ? onClick : undefined}
            >
              {buttonText}
            </span>
          )}
          {suffix && <span>{suffix}</span>}
        </div>
      }
    />
  );
};
