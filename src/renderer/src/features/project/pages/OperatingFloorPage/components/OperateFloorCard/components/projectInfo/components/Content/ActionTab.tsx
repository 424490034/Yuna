import React from 'react';
import styled from 'styled-components';
import { FontSize } from '../../../../../../../../../../styles/FontSize';
import { Color } from '../../../../../../../../../../styles/Color';
import { FontWeight } from '../../../../../../../../../../styles/FontWeight';
import { ProjectInfoTabKeys, ProjectInfoTabOptions } from './consts/actionTab';

type ActionTabProps = {
  options: typeof ProjectInfoTabOptions;
  onTabChange: (value: ProjectInfoTabKeys) => void;
  actionTabKey: ProjectInfoTabKeys;
};

export const ActionTab = ({
  options,
  onTabChange,
  actionTabKey,
}: ActionTabProps) => {
  return (
    <Wrapper>
      {options.map((item) => {
        return (
          <Action
            onClick={() => onTabChange(item.value)}
            key={item.value}
            select={actionTabKey === item.value}
          >
            {item.label}
          </Action>
        );
      })}
    </Wrapper>
  );
};

const Wrapper = styled.div`
  position: absolute;
  left: 12px;
  top: 20px;
  width: 120px;
  font-size: ${FontSize.Small};
  color: ${Color.DisableColor};
`;

const Action = styled.div<{ select: boolean }>`
  width: 100%;
  height: 50px;
  display: flex;
  align-items: center;
  justify-content: center;

  transition: color 0.5s;
  border-top: ${({ select }) => (select ? '1px' : 0)} solid
    ${Color.BorderColorTwo};
  border-left: ${({ select }) => (select ? '1px' : 0)} solid
    ${Color.BorderColorTwo};
  border-bottom: ${({ select }) => (select ? '1px' : 0)} solid
    ${Color.BorderColorTwo};

  border-bottom-left-radius: ${({ select }) => (select ? '8px' : 0)};
  border-top-left-radius: ${({ select }) => (select ? '8px' : 0)};
  color: ${({ select }) => (select ? Color.TextColor : Color.DisableColor)};
  font-weight: ${({ select }) =>
    select ? FontWeight.Bold : FontWeight.Regular};

  background-color: ${({ select }) => (select ? Color.White : 'transparent')};

  cursor: pointer;
  &:hover {
    color: ${Color.TextColor};
    transition: color 0.5s;
  }
`;
