import { Input } from 'antd';
import { TextAreaProps as AntdTextAreaProps } from 'antd/lib/input';
import React, { useMemo } from 'react';
import styled from 'styled-components';
import { FontSize } from '../../../styles/FontSize';
import { FontWeight } from '../../../styles/FontWeight';

const { TextArea: AntdTextArea } = Input;

interface TextAreaProps extends AntdTextAreaProps {
  dataTestId?: string;
  resize?: boolean;
}

const TextAreaStyle = styled(AntdTextArea)<{ height?: string; close?: string }>`
  background: #f7f8fd;
  border-radius: 4px;
  border-color: #f7f8fd;
  color: #232630;
  position: relative;

  &:hover {
    background: #f7f8fd;
  }

  &:focus {
    background: #f7f8fd;
  }

  &[disabled] {
    background: #f7f8fd;
    border-color: #f7f8fd;
  }

  textarea {
    background: #f7f8fd;
    height: ${(p) => p.height};
    resize: ${(p) => p.close};
  }

  &.ant-input-textarea-show-count::after {
    position: absolute;
    bottom: 24px;
    right: 8px;
    user-select: none;
    font-weight: ${FontWeight.Regular};
    font-size: ${FontSize.Small};
    line-height: 18px;
    color: #747c92;
  }
`;

export const TextArea = ({
  dataTestId,
  showCount,
  maxLength,
  resize = true,
  style = {},
  ...rest
}: TextAreaProps) => {
  const showCountReactNode = useMemo(() => {
    if (showCount && maxLength) {
      return {
        formatter: (formatter: { count: number; maxLength?: number }) => {
          return `还可输入${maxLength - formatter.count}字`;
        },
      };
    }

    return showCount || undefined;
  }, [showCount, maxLength]);

  const height = useMemo(() => {
    if (typeof style.height === 'string') {
      return style.height;
    }

    if (typeof style.height === 'number') {
      return `${style.height}px`;
    }

    return undefined;
  }, [style]);

  return (
    <TextAreaStyle
      {...rest}
      maxLength={maxLength}
      showCount={showCountReactNode}
      data-testid={dataTestId}
      bordered={false}
      style={style}
      height={height}
      close={resize ? 'none' : 'auto'}
    />
  );
};
