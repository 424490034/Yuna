import { Windows, AppStore } from '@icon-park/react';

export enum OperateFloorTabKeys {
  ProjectList = 'PROJECT_LIST',
  ProjectGroup = 'PROJECT_GROUP',
  ProjectInfo = 'PROJECT_INFO',
}

export const OperateFloorTabDict = {
  [OperateFloorTabKeys.ProjectList]: '项目操作台',
  [OperateFloorTabKeys.ProjectGroup]: '项目集',
  [OperateFloorTabKeys.ProjectInfo]: '项目详情',
};

export const OperateFloorTabOptions = [
  {
    label: OperateFloorTabDict[OperateFloorTabKeys.ProjectList],
    value: OperateFloorTabKeys.ProjectList,
    Comp: Windows,
  },
  {
    label: OperateFloorTabDict[OperateFloorTabKeys.ProjectGroup],
    value: OperateFloorTabKeys.ProjectGroup,
    Comp: AppStore,
  },
];
