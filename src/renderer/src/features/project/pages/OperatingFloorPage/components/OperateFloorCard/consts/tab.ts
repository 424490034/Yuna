import { Windows } from '@icon-park/react';

export enum OperateFloorTabKeys {
  ProjectList = 'PROJECT_LIST',
  ProjectInfo = 'PROJECT_INFO',
}

export const OperateFloorTabDict = {
  [OperateFloorTabKeys.ProjectList]: '项目操作台',
  [OperateFloorTabKeys.ProjectInfo]: '项目详情',
};

export const OperateFloorTabOptions = [
  {
    label: OperateFloorTabDict[OperateFloorTabKeys.ProjectList],
    value: OperateFloorTabKeys.ProjectList,
    Comp: Windows,
  },
];
