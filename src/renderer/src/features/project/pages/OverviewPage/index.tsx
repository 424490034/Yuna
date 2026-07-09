import React from 'react';
import styled from 'styled-components';
import { Navigate } from '../../components/navigate';
import { Board } from './components/board';
import { BriefCard } from './components/briefCard';
import { AllReducers } from '../../../../reducers';
import { useSelector } from 'react-redux';
import { BasicsCSSTransition } from '../../../../components/basicsCSSTransition';
import { OverviewTabOptions } from '../../consts/tab';
import { useProjectTabConfigContext } from '../../providers/useTabConfig';

export const OverviewPage = () => {
  const { isBrief } = useProjectTabConfigContext();

  const wnapp = useSelector((state: AllReducers) => state.apps.project);

  return (
    <Wrapper>
      <BoardWrapper
        style={{
          maxWidth: wnapp.size !== 'full' ? 'calc(100% - 50px)' : '',
        }}
        className="win11Scroll"
      >
        <Board />
      </BoardWrapper>
      <Navigate tabs={OverviewTabOptions} />
      <BriefWrapper
        className="win11Scroll"
        style={{
          width: wnapp.size === 'full' ? 'auto' : 0,
          minWidth: wnapp.size === 'full' ? 'auto' : 0,
        }}
      >
        <BasicsCSSTransition show={wnapp.size === 'full' ? isBrief : false}>
          <BriefCard />
        </BasicsCSSTransition>
      </BriefWrapper>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 100%;
  height: 100%;
  background-color: #f6f8f8;
  display: flex;
  overflow: hidden;
`;

const BoardWrapper = styled.div`
  flex: 1;
  display: flex;
  overflow-x: hidden;
`;

const BriefWrapper = styled.div`
  max-width: 30%;
  overflow-y: auto;
  overflow-x: hidden;
  min-width: 420px;
  width: auto;
  transition: all 1s;
`;
