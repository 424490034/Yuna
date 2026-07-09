import React, { useMemo } from 'react';
import styled from 'styled-components';
import { useProjectTabConfigContext } from '../../../../providers/useTabConfig';
import { BriefTabKeys, OverviewTabToBriefTabMap } from './consts/tab';
import { BriefDataBoardCard } from './components/DataBoard';
import { BriefBackLogCard } from './components/BackLog';

export const BriefCard = () => {
  const { overviewTabKey } = useProjectTabConfigContext();

  const briefComp = useMemo(() => {
    const tabKey = OverviewTabToBriefTabMap[overviewTabKey];

    return {
      [BriefTabKeys.DataBoard]: <BriefDataBoardCard />,
      [BriefTabKeys.BackLog]: <BriefBackLogCard />,
    }[tabKey];
  }, [overviewTabKey]);

  return <Wrapper className="brief-card">{briefComp}</Wrapper>;
};

const Wrapper = styled.div`
  flex: 1;
  background-color: #ffffff;
  padding: 24px;
  min-width: 420px;
`;
