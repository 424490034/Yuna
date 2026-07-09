import React from 'react';
import styled from 'styled-components';
import { BoardGridWidgetsProvider } from '../../../../../../providers/boardGridWidgets';
import { BoardGridLayout } from '../../../../../../components/GridLayout';
import { BoardWidgets } from '../../consts/board';

export const StatBoardCard = () => {
  return (
    <BoardGridWidgetsProvider initGridWidgets={BoardWidgets}>
      <Wrapper>
        <BoardGridLayout />
      </Wrapper>
    </BoardGridWidgetsProvider>
  );
};

const Wrapper = styled.div`
  flex: 1;
  padding: 24px;
  display: flex;
`;
