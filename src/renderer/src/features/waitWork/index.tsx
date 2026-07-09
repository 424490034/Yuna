import React from 'react';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../reducers';
import { ToolBar } from '../../components/General';
import styled from 'styled-components';
import { WaitWorkRibbon } from './component/Ribbon';
import { WinContentWrapper } from '../../components/winContentWrapper';

export const WaitWork = () => {
  // const apps = useSelector((state: AllReducers) => state.apps);
  const wnapp = useSelector((state: AllReducers) => state.apps.waitWork ?? {});

  return (
    <Wrapper
      className="msfiles floatTab dpShad"
      data-size={wnapp.size}
      data-max={wnapp.max}
      style={{
        ...(wnapp.size == 'cstm' ? (wnapp.dim as unknown as object) : null),
        zIndex: wnapp.z,
      }}
      data-hide={wnapp.hide}
      id={wnapp.icon + 'App'}
      data-menu="test"
    >
      <ToolBar
        app={wnapp.action}
        icon={wnapp.icon}
        size={wnapp.size}
        name="待办事项"
      />
      <WinContentWrapper
        className="windowScreen flex flex-col"
        action={wnapp.action as string}
      >
        <WaitWorkRibbon />
      </WinContentWrapper>
    </Wrapper>
  );
};

const Wrapper = styled.div``;
