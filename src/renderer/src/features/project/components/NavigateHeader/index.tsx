import React from 'react';
import styled from 'styled-components';
import { OverviewTabOptions } from '../../consts/tab';
import { useProjectTabConfigContext } from '../../providers/useTabConfig';

export const NavigateHeader = () => {
  const { projectTabKey, overviewTabKey, updateOverviewTabKey } =
    useProjectTabConfigContext();

  return (
    <Wrapper>
      {OverviewTabOptions.map((item) => {
        if (item.hidden && item.hidden.indexOf(projectTabKey) !== -1) {
          return;
        }
        return (
          <NavCard
            className={`flex justify-center items-center ${
              item.value === overviewTabKey ? 'selected' : ''
            }`}
            key={item.value}
            onClick={() => {
              updateOverviewTabKey(item.value);
            }}
          >
            {item.label}
          </NavCard>
        );
      })}
    </Wrapper>
  );
};

const Wrapper = styled.div`
  height: 40px;
  background: #ffffff;
  width: 100%;
  margin-bottom: 12px;
  display: flex;
  align-items: flex-end;
  padding-left: 8px;
`;

const NavCard = styled.div`
  min-width: 92px;
  height: 30px;

  font-size: 12px;
  text-align: center;
  cursor: pointer;
  margin-right: 5px;
  position: relative;
  &::before {
    transition: all 200ms ease-in;
    position: absolute;
    top: 0;

    z-index: 0;
    content: '';
    pointer-events: none;
    width: 0px;
    background-color: #ffffff;
    height: 2px;
    border-radius: 0 20px 20px 0;
  }

  &:hover {
    color: #3270fd;
  }

  &.selected {
    background-color: #f6f8fa;
    color: #3270fd;
    &::before {
      z-index: 1;
      width: 100%;
      height: 2px;
      background-color: #126cfd;
    }
  }
`;
