import { Analysis, FileCabinet, Terminal, Workbench } from '@icon-park/react';

export enum ProjectTabKeys {
  Overview = 'OVERVIEW',
  OperatingFloor = 'OPERATING_FLOOR',
}

export const ProjectTabDict = {
  [ProjectTabKeys.Overview]: '总控室',
  [ProjectTabKeys.OperatingFloor]: '操作台',
};

export const ProjectTabOptions = [
  {
    label: ProjectTabDict[ProjectTabKeys.Overview],
    value: ProjectTabKeys.Overview,
  },
  {
    label: ProjectTabDict[ProjectTabKeys.OperatingFloor],
    value: ProjectTabKeys.OperatingFloor,
  },
];

export enum OverviewTabKeys {
  DataBoard = 'DATA_BOARD',
  BackLog = 'BACK_LOG',
  CreateProject = 'CREATE_PROJECT',
  Terminal = 'TERMINAL',
  StatBoard = 'STAT_BOARD',
}

export const OverviewTabDict = {
  [OverviewTabKeys.DataBoard]: '基础看板',
  [OverviewTabKeys.StatBoard]: '统计看板',
  [OverviewTabKeys.BackLog]: '待办事项',
  [OverviewTabKeys.CreateProject]: '项目创建',
  [OverviewTabKeys.Terminal]: '终端',
};

export const OverviewTabOptions = [
  {
    label: OverviewTabDict[OverviewTabKeys.DataBoard],
    value: OverviewTabKeys.DataBoard,
    Comp: Workbench,
    hidden: [ProjectTabKeys.OperatingFloor],
  },
  {
    label: OverviewTabDict[OverviewTabKeys.StatBoard],
    value: OverviewTabKeys.StatBoard,
    Comp: Analysis,
    hidden: [ProjectTabKeys.OperatingFloor],
  },
  {
    label: OverviewTabDict[OverviewTabKeys.BackLog],
    value: OverviewTabKeys.BackLog,
    Comp: FileCabinet,
  },
  {
    label: OverviewTabDict[OverviewTabKeys.Terminal],
    value: OverviewTabKeys.Terminal,
    Comp: Terminal,
    hidden: [ProjectTabKeys.OperatingFloor],
  },
];
