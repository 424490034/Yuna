/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  ContextMenuKeys,
  ContextMenuConfigs,
  ContextMenuData,
} from '../consts/contextMenu';
import { ContextMenuPayloadType } from '../hooks/useContextmenuHook';

type Opts = {
  name?: string;
  action?: string;
  payload?: string | boolean;
  dot?: boolean;
  icon?: string;
  check?: boolean | any;
  type?: string;
};

export type MenuDef = {
  name?: string;
  icon?: string;
  type?: string;
  action?: string;
  opts?: Opts[];
  payload?: string;
  dsb?: boolean;
  params?: ContextMenuPayloadType;
};

export type MenuData = {
  width: string;
  secwid: string;
  ispace?: boolean;
};

export type MenuDefState = {
  hide: boolean;
  top: number;
  left: number;
  opts: string;
  attr: null | string;
  dataset: null | string;
  projectId?: number; // info 右键项目相关
  params?: unknown;
  data: {
    desk: MenuData;
    task: MenuData;
    app: MenuData;
  };
  menus: {
    desk: MenuDef[];
    task: MenuDef[];
    app: MenuDef[];
  };
  payload?: {
    top: number;
    left: number;
    menu: string;
    attr: string;
    dataset: string;
  };
};

const defState: MenuDefState = {
  hide: true,
  top: 80,
  left: 360,
  opts: 'desk',
  attr: null,
  dataset: null,
  data: ContextMenuConfigs,
  menus: ContextMenuData,
};

export type MenuDefAction = {
  type: string;
  payload: {
    top: number;
    left: number;
    menu: ContextMenuKeys | string;
    attr: string;
    dataset: string;
    projectId?: number;
    params: unknown;
  };
};

const menusReducer = (state = defState, action: MenuDefAction) => {
  let tmpState = {
    ...state,
  };
  if (action.type == 'MENUHIDE') {
    tmpState.hide = true;
    tmpState.projectId = undefined;
  } else if (action.type == 'MENUSHOW') {
    tmpState.hide = false;
    tmpState.top = (action.payload && action.payload.top) || 272;
    tmpState.left = (action.payload && action.payload.left) || 430;
    tmpState.opts = (action.payload && action.payload.menu) || 'desk';
    tmpState.attr = action.payload && action.payload.attr;
    tmpState.dataset = action.payload && action.payload.dataset;
    tmpState.projectId = action.payload && action.payload.projectId;
    tmpState.params = action.payload && action.payload.params;
  } else if (action.type == 'MENUCHNG') {
    tmpState = {
      ...action.payload,
    } as unknown as MenuDefState;
  }

  return tmpState;
};

export default menusReducer;
