import React, { useState } from 'react';
import styled from 'styled-components';
import { Color } from '../../../styles/Color';
import { Input, InputProps } from 'antd';
import { openFileDialog } from '../../../utils/ipcRenderer';
import { IconPack } from '../../Icon';
import { FolderUpload } from '@icon-park/react';

type ThemeFolderInputProps = {
  value?: string;
  onChange?: (data: string) => void;
  label?: string;
} & InputProps;

export const ThemeFolderInput = ({
  value,
  onChange,
  label = '',
  disabled,
  ...rest
}: ThemeFolderInputProps) => {
  const [isFocus, setIsFocus] = useState(!!value || false);

  // 选择保存位置
  const handleChoosePath = async () => {
    const newPath = await openFileDialog(value || '');
    handleFormChange(newPath);
  };

  // 设置表单值
  const handleFormChange = (data: string) => {
    setIsFocus(true);
    onChange?.(data);
  };
  return (
    <Wrapper className={isFocus ? 'focus-input' : ''}>
      <Input
        disabled={disabled}
        type="value"
        onBlur={() => {
          if (!value) {
            setIsFocus(false);
          }
        }}
        onFocus={() => {
          setIsFocus(true);
        }}
        value={value}
        onClick={handleChoosePath}
        addonAfter={
          <IconPack
            onClick={
              disabled ? undefined : handleChoosePath
            }
            Comp={FolderUpload}
            color={Color.White}
          />
        }
        onChange={(e) => onChange?.(e.target.value)}
        {...rest}
      />
      <label>
        {label.split('').map((item, index) => {
          return (
            <span
              key={index}
              style={{
                transitionDelay: `${(index + 1) * 50}ms`,
              }}
            >
              {item}
            </span>
          );
        })}
      </label>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  position: relative;
  min-width: 200px;

  & input {
    background-color: transparent !important;
    border: 0 !important;
    border-bottom: 2px ${Color.White} solid !important;
    display: block;
    width: 100%;
    padding: 15px 0;
    font-size: 18px;
    color: ${Color.White};
    border-radius: 0;
    &:hover,
    &:focus,
    &:active {
      box-shadow: 0 0 0 0px #fff;
    }
  }

  & .ant-input-group .ant-input-group-addon {
    border: 0;
    border-radius: 0;
    border-bottom: 2px ${Color.White} solid;
  }

  &.focus-input .ant-input-group-addon {
    border-color: lightblue;
  }

  &.focus-input input:focus,
  &.focus-input input:valid {
    outline: 0;
    border-bottom-color: lightblue;
    transition: all 0.3s;
  }

  & label {
    position: absolute;
    top: 15px;
    left: 0;
    pointer-events: none;
  }

  & label span {
    display: inline-block;
    font-size: 18px;
    min-width: 5px;
    color: ${Color.White};
    transition: 0.3s cubic-bezier(0.68, -0.55, 0.265, 1.55);
  }

  &.focus-input label span,
  &.focus-input label span {
    color: lightblue;
    transition: all 0.3s;
    transform: translateY(-30px);
  }
  .ant-input-group-wrapper-status-error .ant-input-group-addon {
    border-color: ${Color.Error} !important;
  }
`;
