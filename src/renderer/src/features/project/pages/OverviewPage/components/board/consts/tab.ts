import { OverviewTabDict, OverviewTabKeys } from '../../../../../consts/tab';

export enum BoardTabKey {
  CreateProject = 'CREATE_PROJECT',
  DataBoard = 'DATA_BOARD',
  BackLog = 'BACK_LOG',
  Terminal = 'TERMINAL',
  StatBoard = 'STAT_BOARD',
}

export const BoardTabDict = {
  [BoardTabKey.CreateProject]: '项目创建',
  [BoardTabKey.DataBoard]: OverviewTabDict[OverviewTabKeys.DataBoard],
  [BoardTabKey.BackLog]: OverviewTabDict[OverviewTabKeys.BackLog],
};

export const OverviewTabToBoardTabMap = {
  [OverviewTabKeys.BackLog]: BoardTabKey.BackLog,
  [OverviewTabKeys.DataBoard]: BoardTabKey.DataBoard,
  [OverviewTabKeys.CreateProject]: BoardTabKey.CreateProject,
  [OverviewTabKeys.Terminal]: BoardTabKey.Terminal,
  [OverviewTabKeys.StatBoard]: BoardTabKey.StatBoard,
};
