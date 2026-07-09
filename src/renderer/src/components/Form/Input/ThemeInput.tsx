import React, { useState } from 'react';
import styled from 'styled-components';
import { Color } from '../../../styles/Color';

type ThemeInputProps = {
  value?: string;
  onChange?: (data: string) => void;
  label?: string;
};

export const ThemeInput = ({
  value,
  onChange,
  label = '',
}: ThemeInputProps) => {
  const [isFocus, setIsFocus] = useState(!!value || false);
  return (
    <Wrapper className={isFocus ? 'focus-input' : ''}>
      <input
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
        onChange={(e) => onChange?.(e.target.value)}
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
    background-color: transparent;
    border: 0;
    border-bottom: 2px ${Color.White} solid;
    display: block;
    width: 100%;
    padding: 15px 0;
    font-size: 18px;
    color: ${Color.White};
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
`;
