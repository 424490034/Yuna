import React from 'react';
import styled from 'styled-components';
import { Color } from '../../styles/Color';

type GitButtonProps = {
  checked?: boolean;
  text: string;
  selectText?: string;
  value: string;
  onClick: (data: string) => void;
};

export const GitButton = ({
  checked,
  text,
  selectText,
  onClick,
  value,
}: GitButtonProps) => {
  if (!text) {
    return <></>;
  }
  return (
    <Wrapper
      className="radio-input"
      text={text}
      selectText={selectText || text}
      onClick={() => onClick(value)}
    >
      <input
        checked={checked}
        onChange={() => {
          onClick(value);
        }}
        name="btn"
        type="radio"
        className="input"
      />
      <span className="span">{text}</span>
    </Wrapper>
  );
};

const Wrapper = styled.div<{ text: string; selectText: string }>`
  &.radio-input {
    position: relative;
    display: flex;
    flex-direction: column;
    margin: 8px;
    min-width: 100px;
    height: 35px;
    cursor: pointer;
  }

  &.radio-input .input {
    position: absolute;
    height: 100%;
    width: 100%;
    margin: 0;
    cursor: pointer;
    z-index: 10;
    opacity: 0;
  }

  &.radio-input .span {
    position: relative;
    display: block;
    width: 100%;
    height: 100%;
    background: #323232;
    border-radius: 10px;
    font-weight: 700;
    font-size: 14px;
    display: flex;
    justify-content: center;
    align-items: center;
    color: ${Color.White};
    background: #666666;
  }

  &.radio-input .span::before {
    content: ' ';
    position: absolute;
    top: 3px;
    left: 3px;
    width: calc(100% - 6px);
    height: calc(100% - 6px);
    border-radius: 8px;
    /* background: #666666; */
    box-shadow: inset -6px -6px 12px #2c2c2c, inset 6px 6px 12px #a0a0a0;
    color: #323232;
    font-weight: 700;
    font-size: 14px;
    display: flex;
    justify-content: center;
    align-items: center;
  }

  & .input:checked ~ .span::before {
    content: ' ';
    color: #ccc;
    text-shadow: 1px 1px 0.5px rgba(0, 255, 0, 0.3);
    border-radius: 8px;
    /* background: #666666; */
    box-shadow: inset 6px 6px 12px #2c2c2c, inset -6px -6px 12px #a0a0a0;
  }

  &.radio-input .span::after {
    content: '';
    height: 6px;
    width: 6px;
    border-radius: 100%;
    background-color: red;
    position: absolute;
    top: calc(50% - 3px);
    right: 20px;
    box-shadow: 1px 1px 3px #9c0000, -1px -1px 3px #ff0000;
  }

  .input:checked ~ .span::after {
    background: #00ff00;
    box-shadow: 1px 1px 3px #009c00, -1px -1px 3px #00ff00;
  }
`;
