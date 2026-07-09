import React from 'react';
import styled from 'styled-components';
import { OverviewCard } from './OverviewCard';
import { WaitStatCard } from './WaitStatCard';
import { QuickAccessCard } from './QuickAccessCard';

export const BriefDataBoardCard = () => {
  return (
    <Wrapper>
      <OverviewCard />
      <WaitStatCard />
      <QuickAccessCard />
    </Wrapper>
  );
};

const Wrapper = styled.div`
  flex: 1;
  padding: 15px 10px 0 10px;
`;
