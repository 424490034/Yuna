import { ProjectFilterKeys } from '../../../../../../main/utils/nodeServer/types';

export const TimeSwitchDict = {
  [ProjectFilterKeys.Week]: '本周',
  [ProjectFilterKeys.Month]: '本月',
  [ProjectFilterKeys.All]: '全部',
};

export const TimeSwitchOptions = [
  {
    label: TimeSwitchDict[ProjectFilterKeys.Week],
    value: ProjectFilterKeys.Week,
  },
  {
    label: TimeSwitchDict[ProjectFilterKeys.Month],
    value: ProjectFilterKeys.Month,
  },
  {
    label: TimeSwitchDict[ProjectFilterKeys.All],
    value: ProjectFilterKeys.All,
  },
];
