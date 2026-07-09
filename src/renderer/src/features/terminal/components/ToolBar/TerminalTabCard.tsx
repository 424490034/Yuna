import React from 'react';
import styled from 'styled-components';
import { Icon } from '../../../../components/General';
import { IconPack } from '../../../../components/Icon';
import { CloseSmall } from '@icon-park/react';

export type TerminalTabCardProps = {
  tabKey: string;
  handleTabKey: (tabKey: string) => void;
  handleDeleteTabKey: (tabKey: string) => void;
  icon: string;
  label: string;
  selectKey: string;
  isCloseBtn?: boolean;
};

export const TerminalTabCard = ({
  icon,
  selectKey,
  tabKey,
  label,
  handleDeleteTabKey,
  handleTabKey,
  isCloseBtn,
}: TerminalTabCardProps) => {
  return (
    <Wrapper isSelect={selectKey === tabKey}>
      <Content className="appFullName text-xss">
        <BackgroundWrapper />
        <BasicsWrapper
          className="content-terminal"
          isSelect={selectKey === tabKey}
          onClick={() => handleTabKey(tabKey)}
        >
          <Icon src={icon} width={14} />
          <TitleWrapper title={label}>{label}</TitleWrapper>
          {!isCloseBtn && (
            <CloseWrapper
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                handleDeleteTabKey(tabKey);
              }}
            >
              <IconPack Comp={CloseSmall} color="#fff" />
            </CloseWrapper>
          )}
        </BasicsWrapper>
      </Content>
    </Wrapper>
  );
};

const Wrapper = styled.div<{ isSelect: boolean }>`
  width: 200px;
  height: 100%;
  display: flex;
  transition: all 0.5s;
  background-color: ${({ isSelect }) => (isSelect ? '#0c0c0c' : '#2e2e2e')};
  cursor: pointer;
  position: relative;

  &:hover {
    /* background-color: ${({ isSelect }) =>
      isSelect ? '#0c0c0c' : '#191919'}; */
    transition: all 0.5s;

    .content-terminal {
      transition: all 0.5s;
      background-color: ${({ isSelect }) => (isSelect ? '#0c0c0c' : '#191919')};
      border-top-left-radius: ${({ isSelect }) => (isSelect ? '8px' : 0)};
      border-top-right-radius: ${({ isSelect }) => (isSelect ? '8px' : 0)};
    }

    &::after,
    &::before {
      background-color: ${({ isSelect }) => (isSelect ? '#2e2e2e' : '#191919')};
    }

    &::after {
      border-top-right-radius: ${({ isSelect }) => (isSelect ? 0 : '8px')};
      border-bottom-left-radius: ${({ isSelect }) => (isSelect ? '8px' : 0)};
    }

    &::before {
      border-top-left-radius: ${({ isSelect }) => (isSelect ? 0 : '8px')};
      border-bottom-right-radius: ${({ isSelect }) => (isSelect ? '8px' : 0)};
    }
  }

  &::after {
    content: ' ';
    width: 9px;
    height: 100%;
    border-bottom-left-radius: 8px;
    transition: all 0.5s;

    background-color: #2e2e2e;
  }

  &::before {
    content: ' ';
    width: 9px;
    height: 100%;
    border-bottom-right-radius: 8px;
    background-color: #2e2e2e;
    transition: all 0.5s;
  }
`;

const BackgroundWrapper = styled.div`
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  z-index: 1;

  background-color: #2e2e2e;
`;

const BasicsWrapper = styled.div<{ isSelect: boolean }>`
  position: relative;
  z-index: 2;
  flex: 1;
  display: flex;
  align-items: center;
  background-color: ${({ isSelect }) => (isSelect ? '#0c0c0c' : '#2e2e2e')};
  border-top-left-radius: 8px;
  border-top-right-radius: 8px;
  height: 100%;

  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 0 9px;
  padding-right: 15px;
  transition: all 0.5s;
`;

const TitleWrapper = styled.div`
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const Content = styled.div`
  position: relative;
  flex: 1;
  height: 100%;

  display: flex;
  align-items: center;
`;

const CloseWrapper = styled.div`
  width: 10px;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;

  position: absolute;
  right: 5px;
  cursor: pointer;
`;
