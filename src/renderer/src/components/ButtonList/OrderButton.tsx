import { Tooltip } from 'antd';
import React from 'react';
import styled from 'styled-components';

type OrderButtonProps<T> = {
  text: string;
  data?: T;
  onClick?: (data: T) => void;
  tooltip?: string;
};

export function OrderButton<T>({
  text,
  data,
  onClick,
  tooltip,
}: OrderButtonProps<T>) {
  return (
    <Tooltip title={tooltip}>
      <Button
        className="learn-more"
        onClick={() => {
          onClick?.(data as T);
        }}
      >
        <span className="circle" aria-hidden="true">
          <span className="icon arrow"></span>
        </span>
        <span className="button-text">{text}</span>
      </Button>
    </Tooltip>
  );
}

const Button = styled.div`
  position: relative;
  display: inline-block;
  cursor: pointer;
  outline: none;
  border: 0;
  vertical-align: middle;
  text-decoration: none;
  background: transparent;
  padding: 0;
  font-size: inherit;
  font-family: inherit;
  &.learn-more {
    min-width: 8rem;
    height: auto;
  }

  &.learn-more .circle {
    transition: all 0.45s cubic-bezier(0.65, 0, 0.076, 1);
    position: relative;
    display: block;
    margin: 0;
    width: 2rem;
    height: 2rem;
    background: #282936;
    border-radius: 1.625rem;
  }

  &.learn-more .circle .icon {
    transition: all 0.45s cubic-bezier(0.65, 0, 0.076, 1);
    position: absolute;
    top: 0;
    bottom: 0;
    margin: auto;
    background: #fff;
  }

  &.learn-more .circle .icon.arrow {
    transition: all 0.45s cubic-bezier(0.65, 0, 0.076, 1);
    left: 0.625rem;
    width: 1.125rem;
    height: 0.125rem;
    background: none;
    margin-left: -8px;
  }

  &.learn-more .circle .icon.arrow::before {
    position: absolute;
    content: '';
    top: -0.25rem;
    right: 0;
    width: 0.625rem;
    height: 0.625rem;
    border-top: 0.125rem solid #fff;
    border-right: 0.125rem solid #fff;
    transform: rotate(45deg);
  }

  &.learn-more .button-text {
    transition: all 0.45s cubic-bezier(0.65, 0, 0.076, 1);
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    padding: 0.3rem 0;
    margin: 0 0 0 2rem;
    color: #282936;
    font-weight: 700;
    line-height: 1.6;
    text-align: center;
    /* text-transform: uppercase; */
  }

  &:hover .circle {
    width: 100%;
  }

  &:hover .circle .icon.arrow {
    background: #fff;
    transform: translate(1rem, 0);
    left: 0;
    margin-left: 0;
  }

  &:hover .circle .icon.arrow::before {
    right: 0.0625rem;
  }

  &:hover .button-text {
    color: #fff;
  }
`;
