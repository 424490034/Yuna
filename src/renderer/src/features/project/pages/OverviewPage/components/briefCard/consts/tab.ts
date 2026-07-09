import { OverviewTabDict, OverviewTabKeys } from '../../../../../consts/tab';

export enum BriefTabKeys {
  DataBoard = 'DATA_BOARD',
  BackLog = 'BACK_LOG',
}

export const BriefTabDict = {
  [BriefTabKeys.DataBoard]: OverviewTabDict[OverviewTabKeys.DataBoard],
  [BriefTabKeys.BackLog]: OverviewTabDict[OverviewTabKeys.BackLog],
};

export const OverviewTabToBriefTabMap = {
  [OverviewTabKeys.BackLog]: BriefTabKeys.BackLog,
  [OverviewTabKeys.DataBoard]: BriefTabKeys.DataBoard,
  [OverviewTabKeys.CreateProject]: BriefTabKeys.DataBoard,
  [OverviewTabKeys.Terminal]: BriefTabKeys.DataBoard,
  [OverviewTabKeys.StatBoard]: BriefTabKeys.DataBoard,
};
