import React from 'react';
import styled from 'styled-components';

interface RadioItem {
  label: string;
  value: string;
}

interface RadioProps {
  list: RadioItem[];
  value: string; // 当前选中的值
  onChange: (value: string) => void; // 选中变化时触发的回调函数
}

export const PlayListRadio: React.FC<RadioProps> = ({
  list,
  value,
  onChange,
}) => {
  return (
    <StyledWrapper totalRadio={list.length}>
      <div className="radio-container">
        {list.map((item) => (
          <React.Fragment key={item.value}>
            <input
              id={`radio-${item.value}`}
              name="radio"
              type="radio"
              value={item.value}
              checked={value === item.value} // 根据外部传入的 value 判断是否选中
              onChange={() => onChange(item.value)} // 选中时触发 onChange
            />
            <label htmlFor={`radio-${item.value}`}>{item.label}</label>
          </React.Fragment>
        ))}
        <div className="glider-container">
          <div className="glider" />
        </div>
      </div>
    </StyledWrapper>
  );
};

const StyledWrapper = styled.div<{ totalRadio: number }>`
  .radio-container {
    --main-color: #f7e479;
    --main-color-opacity: #f7e4791c;
    --total-radio: ${(props) => props.totalRadio};

    display: flex;
    flex-direction: column;
    position: relative;
    padding-left: 0.5rem;
    min-width: 150px;
  }

  .radio-container input {
    cursor: pointer;
    appearance: none;
  }

  .radio-container .glider-container {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    background: linear-gradient(
      0deg,
      rgba(0, 0, 0, 0) 0%,
      rgba(27, 27, 27, 1) 50%,
      rgba(0, 0, 0, 0) 100%
    );
    width: 1px;
  }

  .radio-container .glider-container .glider {
    position: relative;
    height: calc(100% / var(--total-radio));
    width: 100%;
    background: linear-gradient(
      0deg,
      rgba(0, 0, 0, 0) 0%,
      var(--main-color) 50%,
      rgba(0, 0, 0, 0) 100%
    );
    transition: transform 0.5s cubic-bezier(0.37, 1.95, 0.66, 0.56);
  }

  .radio-container .glider-container .glider::before {
    content: '';
    position: absolute;
    height: 60%;
    width: 300%;
    top: 50%;
    transform: translateY(-50%);
    background: var(--main-color);
    filter: blur(10px);
  }

  .radio-container .glider-container .glider::after {
    content: '';
    position: absolute;
    left: 0;
    height: 100%;
    min-width: 150px;
    background: linear-gradient(
      90deg,
      var(--main-color-opacity) 0%,
      rgba(0, 0, 0, 0) 100%
    );
  }

  .radio-container label {
    cursor: pointer;
    padding: 1rem;
    position: relative;
    color: grey;
    transition: all 0.3s ease-in-out;
  }

  .radio-container input:checked + label {
    color: var(--main-color);
  }

  /* Dynamically adjust the glider's position based on the input selected */
  ${(props) => {
    return Array.from({ length: props.totalRadio }).map(
      (item, index) => `
        .radio-container input:nth-of-type(${
          index + 1
        }):checked ~ .glider-container .glider {
          transform: translateY(${index * 100}%);
        }
      `
    );
  }}
`;
