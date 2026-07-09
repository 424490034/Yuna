import React from 'react';
import styled from 'styled-components';
import { useLTCTabConfigContext } from '../../providers/useTabConfig';
import { LTCTabOptions } from '../../consts/tab';

export const Tab = () => {
  const { ltcTabKey, updateLTCTabKey } = useLTCTabConfigContext();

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
        {LTCTabOptions.map((item) => {
          return (
            <TabCard
              className={ltcTabKey === item.value ? 'selected' : undefined}
              key={item.value}
              onClick={() => updateLTCTabKey(item.value)}
            >
              <item.Comp size={14} style={{ marginRight: 6 }} />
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
  min-width: 120px;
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
    color: #333;
    transition: color 0.5s;
  }

  &::before {
    position: absolute;
    bottom: 0;
    left: 50%;
    transform: translateX(-50%);
    z-index: 1;
    content: '';
    pointer-events: none;
    width: 0;
    background-color: #126cfd;
    height: 4px;
    border-radius: 20px 20px 0 0;
    transition: all 0.5s;
  }

  &.selected {
    color: #333;
    &::before {
      width: 60%;
      transition: all 0.5s;
    }
  }
`;
