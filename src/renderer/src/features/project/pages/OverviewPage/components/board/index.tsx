import React, { useMemo } from 'react';
import { useProjectTabConfigContext } from '../../../../providers/useTabConfig';
import { DataBoardCard } from './components/DataBoard';
import { BackLogCard } from './components/BackLog';
import { BoardTabKey, OverviewTabToBoardTabMap } from './consts/tab';
import { CreateProjectCard } from './components/CreateProject';
import { TerminalBoard } from './components/Terminal';
import { StatBoardCard } from './components/StatBoard';

export const Board = () => {
  const { overviewTabKey } = useProjectTabConfigContext();

  const boardComp = useMemo(() => {
    const tabKey = OverviewTabToBoardTabMap[overviewTabKey];

    return {
      [BoardTabKey.DataBoard]: <DataBoardCard />,
      [BoardTabKey.BackLog]: <BackLogCard />,
      [BoardTabKey.CreateProject]: <CreateProjectCard />,
      [BoardTabKey.Terminal]: <TerminalBoard />,
      [BoardTabKey.StatBoard]: <StatBoardCard />,
    }[tabKey];
  }, [overviewTabKey]);

  return boardComp ?? <></>;
};
