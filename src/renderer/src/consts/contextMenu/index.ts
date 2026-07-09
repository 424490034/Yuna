import { AppMenuDataConfig, AppMenus } from './app';
import { DeskMenuDataConfig, DeskMenus } from './desk';
import { TaskMenuDataConfig, TaskMenus } from './task';
import { TerminalMenuDataConfig, TerminalMenus } from './terminal';
import { WinAppMenuDataConfig, WinAppMenus } from './winApp';

export enum ContextMenuKeys {
  Desk = 'desk',
  Task = 'task',
  App = 'app',
  WinApp = 'winApp',

  Terminal = 'terminal',
}

export const ContextMenuConfigs = {
  [ContextMenuKeys.App]: AppMenuDataConfig,
  [ContextMenuKeys.WinApp]: WinAppMenuDataConfig,
  [ContextMenuKeys.Desk]: DeskMenuDataConfig,
  [ContextMenuKeys.Task]: TaskMenuDataConfig,
  [ContextMenuKeys.Terminal]: TerminalMenuDataConfig,
};

export const ContextMenuData = {
  [ContextMenuKeys.App]: AppMenus,
  [ContextMenuKeys.WinApp]: WinAppMenus,
  [ContextMenuKeys.Desk]: DeskMenus,
  [ContextMenuKeys.Task]: TaskMenus,
  [ContextMenuKeys.Terminal]: TerminalMenus,
};
