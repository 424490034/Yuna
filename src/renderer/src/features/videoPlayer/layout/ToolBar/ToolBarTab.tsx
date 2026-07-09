import React from 'react';
import styled from 'styled-components';
import { TabOption } from '../../../../types';

export type ToolBarTabProps<T> = {
  options: TabOption<T>[];
  selectKey: T;
  onTabChange: (data: T) => void;
};

export const ToolBarTab = function <T>({
  options,
  selectKey,
  onTabChange,
}: ToolBarTabProps<T>) {
  return (
    <TabBarWrapper className="flex-grow justify-center flex">
      <div
        className="flex"
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
        }}
        onMouseDown={(e) => {
          e.stopPropagation();
          e.preventDefault();
        }}
      >
        {options.map((item) => {
          return (
            <TabCard
              className={selectKey === item.value ? 'selected' : undefined}
              key={item.value as string}
              onClick={() => onTabChange(item.value)}
            >
              {item.label}
            </TabCard>
          );
        })}
      </div>
    </TabBarWrapper>
  );
};

const TabBarWrapper = styled.div`
  height: 100%;
`;

const TabCard = styled.div`
  min-width: 100px;
  height: 100%;
  color: #80858f;
  font-size: 0.64em;

  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  position: relative;
  transition: all 0.5s;

  &:hover {
    color: #fff;
    transition: color 0.5s;
  }

  &::before {
    position: absolute;
    bottom: 0;

    z-index: 1;
    content: '';
    pointer-events: none;
    width: 0;
    background-color: #126cfd;
    height: 4px;
    border-radius: 20px 20px 0 0;
  }

  &.selected {
    color: #fff;
    &::before {
      width: 20%;
      transition: all 0.5s;
    }
  }
`;
