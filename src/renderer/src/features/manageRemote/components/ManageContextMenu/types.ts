import { MacMenuItem } from '../../consts/contextMenu';

// info 菜单项矩形信息
export type MacMenuItemRect = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};

// info 菜单点击处理函数
export type MacMenuClickHandler = (
  item: MacMenuItem,
  element?: HTMLElement,
) => void | Promise<void>;
