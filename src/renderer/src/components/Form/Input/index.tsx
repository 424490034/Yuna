import { Input as AntdInput, InputProps } from 'antd';
import type { InputRef } from 'antd';
import React, { useCallback } from 'react';
import styled from 'styled-components';

const InputStyle = styled(AntdInput)`
  background: #f7f8fd;
  border-radius: 4px;
  border-color: #f7f8fd;
  color: #232630;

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

  &.ant-input-status-error:not(.ant-input-disabled):not(
      .ant-input-borderless
    ).ant-input {
    background: #f7f8fd;
  }

  input {
    background: #f7f8fd;
  }

  &.ant-input-affix-wrapper-disabled {
    background: #f2f2f5;
    color: #747c92;
  }
`;

type CustomInputProps = InputProps & {
  tabToFillPlaceholder?: boolean;
};

type CompoundedComponent = React.ForwardRefExoticComponent<
  CustomInputProps & React.RefAttributes<InputRef>
> & {
  Search: typeof AntdInput.Search;
  TextArea: typeof AntdInput.TextArea;
  Password: typeof AntdInput.Password;
  Group: typeof AntdInput.Group;
};

export const Input = React.forwardRef<InputRef, CustomInputProps>(
  (
    {
      tabToFillPlaceholder,
      placeholder,
      value,
      onChange,
      onKeyDown,
      ...restProps
    },
    ref,
  ) => {
    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (tabToFillPlaceholder && e.key === 'Tab' && placeholder && !value) {
          e.preventDefault();
          const syntheticEvent = {
            target: { value: placeholder },
          } as React.ChangeEvent<HTMLInputElement>;
          onChange?.(syntheticEvent);
        }
        onKeyDown?.(e);
      },
      [tabToFillPlaceholder, placeholder, value, onChange, onKeyDown],
    );

    return (
      <InputStyle
        ref={ref}
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        onKeyDown={handleKeyDown}
        {...restProps}
      />
    );
  },
) as CompoundedComponent;

Input.displayName = 'Input';

Input.Search = AntdInput.Search;
Input.TextArea = AntdInput.TextArea;
Input.Password = AntdInput.Password;
Input.Group = AntdInput.Group;
