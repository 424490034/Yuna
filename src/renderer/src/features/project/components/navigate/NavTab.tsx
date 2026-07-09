import React from 'react';
import styled from 'styled-components';
import { IconPack } from '../../../../components/Icon';
import { IIconProps } from '@icon-park/react/lib/runtime';
import { OverviewTabKeys } from '../../consts/tab';

type NavTabProps<T> = {
  Comp: React.FunctionComponent<IIconProps>;
  size?: number;
  onClick: (tabKey: T | OverviewTabKeys) => void;
  tabKey: T | OverviewTabKeys;
  selected: boolean;
  title?: string;
};

export const NavTab = function <T>({
  selected,
  Comp,
  size = 24,
  onClick,
  tabKey,
  title,
}: NavTabProps<T>) {
  return (
    <Wrapper
      onClick={() => onClick?.(tabKey)}
      className={`flex justify-center items-center ${
        selected ? 'selected' : ''
      }`}
      title={title}
    >
      <IconPack Comp={Comp} size={size} />
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 50px;
  height: 60px;
  cursor: pointer;
  color: #272e32;
  transition: all 200ms ease-in;
  position: relative;

  &::before {
    transition: all 200ms ease-out;
    position: absolute;
    left: 0;

    z-index: 0;
    content: '';
    pointer-events: none;
    width: 0px;
    background-color: #ffffff;
    height: 0;
    border-radius: 0 20px 20px 0;
  }

  &:hover {
    color: #3270fd;
  }

  &.selected {
    background-color: #ffffff;
    color: #3270fd;
    &::before {
      z-index: 1;
      width: 4px;
      height: 100%;
      background-color: #126cfd;
    }
  }
`;
