import { OpenOrderCompType } from '../../../../../consts/openOrderType';

export enum QuickAddOrderFormKeys {
  Type = 'type',
  Order = 'order',
  Title = 'title',
  Svg = 'svg',
  OrderSelect = 'orderSelect',
}

export const QuickAddOrderFormLabels = {
  [QuickAddOrderFormKeys.Type]: '快捷指令类型',
  [QuickAddOrderFormKeys.Title]: '项目指令标题',
  [QuickAddOrderFormKeys.OrderSelect]: '项目指令选择',
  [QuickAddOrderFormKeys.Order]: '项目指令内容',
  [QuickAddOrderFormKeys.Svg]: '项目指令图标',
};

export type QuickAddOrderFormValues = {
  [QuickAddOrderFormKeys.Type]: OpenOrderCompType;
  [QuickAddOrderFormKeys.OrderSelect]?: string[]; // info 仅OpenOrderCompType.ProjectOrder 时需要填写
  [QuickAddOrderFormKeys.Order]?: string; // info 仅OpenOrderCompType.ProjectOrder 时需要填写
  [QuickAddOrderFormKeys.Title]?: string; // info 仅OpenOrderCompType.ProjectOrder 时需要填写
  [QuickAddOrderFormKeys.Svg]?: string; // info 仅OpenOrderCompType.ProjectOrder 时需要填写
};
