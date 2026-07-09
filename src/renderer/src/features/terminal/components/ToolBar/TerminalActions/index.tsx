import React, { useCallback } from 'react';
import styled from 'styled-components';
import { IconPack } from '../../../../../components/Icon';
import { More, Plus } from '@icon-park/react';
import { useUserTerminalConfigContext } from '../../../../../providers/userTerminalConfig';
import { MoreTerminal } from './MoreTerminal';
import { TerminalTabItem } from '..';

type TerminalActionsProps = {
  moreVisible: boolean;
  setMoreVisible: (vis: boolean) => void;

  tabs: TerminalTabItem[];
  selectKey: string;
  handleTabKey: (tabKey: string) => void;
};

export const TerminalActions = ({
  moreVisible,
  setMoreVisible,
  tabs = [],
  selectKey,
  handleTabKey,
}: TerminalActionsProps) => {
  const { addTerminal } = useUserTerminalConfigContext();

  const createNewTerminal = useCallback(() => {
    addTerminal({
      projectName: '命令提示符',
    });
  }, [addTerminal]);

  return (
    <Wrapper>
      <MoreWrapper disabled={!tabs.length}>
        <IconPack
          Comp={More}
          color="#fff"
          // style={{
          //   cursor: !tabs.length ? 'no-dorp' : 'pointer',
          // }}
          onClick={() => !!tabs.length && setMoreVisible(!moreVisible)}
        />
        <MoreTerminal
          moreVisible={moreVisible}
          tabs={tabs}
          selectKey={selectKey}
          handleTabKey={handleTabKey}
        />
      </MoreWrapper>
      <AddWrapper onClick={createNewTerminal}>
        <IconPack Comp={Plus} color="#fff" />
      </AddWrapper>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 70px;
  height: 100%;
  display: flex;
  padding-top: 9px;
`;

const AddWrapper = styled.div`
  width: 34px;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.5s;
  cursor: pointer;
  border-top-right-radius: 8px;
  border-bottom-right-radius: 8px;

  &:hover {
    background-color: #3b3b3b;
  }
`;

const MoreWrapper = styled.div<{ disabled: boolean }>`
  width: 34px;
  display: ${({ disabled }) => (disabled ? 'none' : 'flex')};
  height: 100%;
  border-right: 1px solid #3b3b3b;
  align-items: center;
  justify-content: center;
  transition: all 0.5s;
  cursor: ${({ disabled }) => (disabled ? 'no-drop' : 'pointer')};

  position: relative;
  border-top-left-radius: 8px;
  border-bottom-left-radius: 8px;
  &:hover {
    background-color: #3b3b3b;
  }
`;
