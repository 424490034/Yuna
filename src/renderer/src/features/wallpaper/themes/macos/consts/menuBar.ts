export enum MenuBarPosition {
  Top = 'top',
  Bottom = 'bottom',
  Left = 'left',
  Right = 'right',
}

export const MenuBarPositionValues = Object.values(MenuBarPosition);

export const isMenuBarHorizontalPosition = (position: MenuBarPosition) =>
  position === MenuBarPosition.Top || position === MenuBarPosition.Bottom;

export const isMenuBarVerticalPosition = (position: MenuBarPosition) =>
  position === MenuBarPosition.Left || position === MenuBarPosition.Right;
