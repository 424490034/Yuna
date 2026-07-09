// info 菜单栏停靠位置枚举
export enum MenuBarPosition {
  Top = 'top',
  Bottom = 'bottom',
  Left = 'left',
  Right = 'right',
}

// info 菜单栏位置所有可选值
export const MenuBarPositionValues = Object.values(MenuBarPosition);

// info 判断菜单栏是否为水平位置
export const isMenuBarHorizontalPosition = (position: MenuBarPosition) =>
  position === MenuBarPosition.Top || position === MenuBarPosition.Bottom;

// info 判断菜单栏是否为垂直位置
export const isMenuBarVerticalPosition = (position: MenuBarPosition) =>
  position === MenuBarPosition.Left || position === MenuBarPosition.Right;
