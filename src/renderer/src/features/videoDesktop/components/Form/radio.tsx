import React from 'react';
import styled from 'styled-components';
import { RadioOption } from '../../../../types';

type WallpaperRadioProps<T> = {
  options: RadioOption<T>[];
  value?: T;
  onChange?: (value: T) => void;
};

export const WallpaperRadio = function <T>({
  value,
  options,
  onChange,
}: WallpaperRadioProps<T>) {
  return (
    <StyledWrapper>
      <div className="input">
        {options.map((item, index) => {
          return (
            <button
              className={`value ${value === item.value ? 'select' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                onChange?.(item.value);
              }}
              key={index}
              disabled={item.disabled}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </StyledWrapper>
  );
};

const StyledWrapper = styled.div`
  .input {
    display: flex;
    flex-direction: row;
    width: auto;
    justify-content: center;
    border-radius: 5px;
    align-items: center;
  }

  .value {
    background-color: transparent;
    border: none;
    padding: 10px;
    color: white;
    display: flex;
    position: relative;
    gap: 5px;
    cursor: pointer;
    border-radius: 4px;
    margin: 0 10px 0 10px;
    transition: all 1s;
  }

  .value:focus,
  .value:active {
    outline: none;
  }

  .value::before {
    content: '';
    position: absolute;
    top: 5px;
    left: -10px;
    width: 5px;
    height: 80%;
    background-color: #2f81f7;
    border-radius: 5px;
    opacity: 0;
  }

  .select::before,
  .select::before {
    opacity: 1;
    transition: all 1s;
  }

  .select {
    color: #2f81f7;
  }

  .value:hover {
    background-color: #21262c26;
  }
`;
