import React from 'react';
import styled from 'styled-components';
import { BasicsCSSTransition } from '../../../../../components/basicsCSSTransition';
import { Icon } from '../../../../../components/General';
import { TerminalTabItem } from '..';

type MoreTerminalProps = {
  moreVisible: boolean;
  tabs: TerminalTabItem[];
  selectKey: string;
  handleTabKey: (tabKey: string) => void;
};

export const MoreTerminal = ({
  moreVisible,
  tabs,
  selectKey,
  handleTabKey,
}: MoreTerminalProps) => {
  return (
    <MoreTerminalWrapper show={moreVisible} tabs={tabs}>
      <BasicsCSSTransition model="bottom" show={moreVisible}>
        <MoreTerminalContentWrapper>
          {tabs.map((item) => {
            return (
              <BasicsWrapper
                key={item.key}
                select={item.key === selectKey}
                onClick={() => {
                  handleTabKey(item.key);
                }}
              >
                <Icon src="terminal" width={14} />
                <Text>{item.label}</Text>
              </BasicsWrapper>
            );
          })}
        </MoreTerminalContentWrapper>
      </BasicsCSSTransition>
    </MoreTerminalWrapper>
  );
};

const MoreTerminalWrapper = styled.div<{
  show: boolean;
  tabs: TerminalTabItem[];
}>`
  position: absolute;
  z-index: 888;
  right: -150px;
  top: 33px;

  width: 300px;
  height: ${({ tabs = [] }) => `${tabs.length * 30 + 16}px`};
  overflow: hidden;
  pointer-events: ${({ show }) => (show ? 'auto' : 'none')};
`;

const MoreTerminalContentWrapper = styled.div`
  width: 100%;
  height: 100%;
  overflow: auto;
  background-color: #2f2f2f;
  border-radius: 8px;
  padding: 8px;
`;

const BasicsWrapper = styled.div<{ select?: boolean }>`
  width: 100%;
  height: 30px;

  color: ${({ select }) => (select ? '#fff' : '#ccc')};

  display: flex;
  align-items: center;

  transition: all 0.5s;
  border-radius: 8px;

  background-color: ${({ select }) => (select ? '#171717' : '2f2f2f')};

  &:hover {
    color: #fff;
  }
`;

const Text = styled.div`
  height: 30px;
  line-height: 30px;
  flex: 1;
  max-width: 254px;

  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  font-size: 12px;
`;
