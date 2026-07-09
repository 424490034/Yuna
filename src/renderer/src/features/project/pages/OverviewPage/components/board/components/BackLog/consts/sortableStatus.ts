import { Color } from '../../../../../../../../../styles/Color';

// info 卡片优先级状态
export enum PriorityStatusKeys {
  Max = 'MAX',
  Higher = 'HIGHER',
  Normal = 'NORMAL',
  Lower = 'LOWER',
  Min = 'MIN',
}

export const PriorityStatusDict = {
  [PriorityStatusKeys.Max]: '最高',
  [PriorityStatusKeys.Higher]: '较高',
  [PriorityStatusKeys.Normal]: '普通',
  [PriorityStatusKeys.Lower]: '较低',
  [PriorityStatusKeys.Min]: '最低',
};

export const PriorityStatusColor = {
  [PriorityStatusKeys.Max]: Color.PriorityMax,
  [PriorityStatusKeys.Higher]: Color.PriorityHigher,
  [PriorityStatusKeys.Normal]: Color.PriorityNormal,
  [PriorityStatusKeys.Lower]: Color.PriorityLower,
  [PriorityStatusKeys.Min]: Color.PriorityMin,
};
