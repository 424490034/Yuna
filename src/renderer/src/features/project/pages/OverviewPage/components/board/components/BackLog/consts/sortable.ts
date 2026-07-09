import { Color } from '../../../../../../../../../styles/Color';
import { PriorityStatusKeys } from './sortableStatus';

export type SortableItem = {
  id: string;
  compName: string;
  priorityStatus?: PriorityStatusKeys;
};

export enum SortableKeys {
  WaitDesign = 'WAIT_DESIGN',
  Analyse = 'ANALYSE',
  WaitDevelop = 'WAIT_DEVELOP',
  Develop = 'DEVELOP',
  WaitTest = 'WAIT_TEST',
  Test = 'TEST',
  WaitReceiving = 'WAIT_RECEIVING',
  Receiving = 'RECEIVING',
}

export const SortableKeyDict = {
  [SortableKeys.WaitDesign]: '待设计',
  [SortableKeys.Analyse]: '分析中',
  [SortableKeys.WaitDevelop]: '待开发',
  [SortableKeys.Develop]: '开发中',
  [SortableKeys.WaitTest]: '待测试',
  [SortableKeys.Test]: '测试中',
  [SortableKeys.WaitReceiving]: '待验收',
  [SortableKeys.Receiving]: '已验收',
};

// info 卡片状态颜色
export const SortableKeyColor = {
  [SortableKeys.WaitDesign]: Color.WaitDesign,
  [SortableKeys.Analyse]: Color.Analyse,
  [SortableKeys.WaitDevelop]: Color.WaitDevelop,
  [SortableKeys.Develop]: Color.Develop,
  [SortableKeys.WaitTest]: Color.WaitTest,
  [SortableKeys.Test]: Color.Test,
  [SortableKeys.WaitReceiving]: Color.WaitReceiving,
  [SortableKeys.Receiving]: Color.Receiving,
};

export const SortableOptions = [
  {
    label: SortableKeyDict[SortableKeys.WaitDesign],
    value: SortableKeys.WaitDesign,
  },
  {
    label: SortableKeyDict[SortableKeys.Analyse],
    value: SortableKeys.Analyse,
  },
  {
    label: SortableKeyDict[SortableKeys.WaitDevelop],
    value: SortableKeys.WaitDevelop,
  },
  {
    label: SortableKeyDict[SortableKeys.Develop],
    value: SortableKeys.Develop,
  },
  {
    label: SortableKeyDict[SortableKeys.WaitTest],
    value: SortableKeys.WaitTest,
  },
  {
    label: SortableKeyDict[SortableKeys.Test],
    value: SortableKeys.Test,
  },
  {
    label: SortableKeyDict[SortableKeys.WaitReceiving],
    value: SortableKeys.WaitReceiving,
  },
  {
    label: SortableKeyDict[SortableKeys.Receiving],
    value: SortableKeys.Receiving,
  },
];
