/* eslint-disable @typescript-eslint/no-explicit-any */
import { IpcMainKey } from '../consts/ipcRenderer';
import { allApps, AllApps } from '../utils/afApps';

let dev = '';
if ((process as unknown as NodeJS.Process).env.NODE_ENV == 'development') {
  dev = ''; // set the name (lowercase) of the app you are developing so that it will be opened on refresh
}

export type ParamsType = Record<string, unknown>;

/**
 * Edge 浏览器标签页状态
 */
export interface EdgeTabState {
  id: string;
  title: string;
  url: string;
  favicon?: string;
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  createdAt: number;
  isActive: boolean;
}

export type DefIcon = {
  size: string;
  hide: boolean;
  max: null | boolean;
  z: number;
  params?: Record<string, string | number | ParamsType>;
  /** Edge 浏览器标签页列表 */
  tabs?: EdgeTabState[];
  /** 当前激活的标签页 ID */
  activeTabId?: string | null;
  /** 应用附加数据 */
  data?: {
    invert?: boolean;
    url?: string;
  };
} & AllApps;

export type DefState = {
  [name: string]: DefIcon;
} & {
  hz: number;
};

const defState = {} as DefState;
for (let i = 0; i < allApps.length; i++) {
  defState[allApps[i].icon] = allApps[i] as DefIcon;
  defState[allApps[i].icon as keyof typeof defState].size = 'full';
  defState[allApps[i].icon].hide = true;
  defState[allApps[i].icon].max = null;
  defState[allApps[i].icon].z = 0;

  if (allApps[i].icon === 'downloadFlat' && allApps[i].dim) {
    defState[allApps[i].icon].size = 'cstm';
    defState[allApps[i].icon].dim = allApps[i].dim;
  }

  if (allApps[i].icon == dev) {
    defState[allApps[i].icon].size = 'mini';
    defState[allApps[i].icon].hide = false;
    defState[allApps[i].icon].max = true;
    defState[allApps[i].icon].z = 1;
  }
}

defState.hz = 2;

const appReducer = (state = defState, action: any) => {
  let tmpState = { ...state };
  // info 文件资源管理器定制逻辑
  if (action.type === 'EXPLORER') {
    window.electron?.desktopApp.openFileExplorer();
    return tmpState;
    // info 垃圾回收站定制逻辑
  } else if (action.type === 'MYRECYCLEBINFOLDER') {
    window.electron?.desktopApp.openRecycleBin();
    return tmpState;
    // info 我的电脑定制逻辑
  } else if (action.type === 'MYCOMPUTER') {
    window.electron?.desktopApp.openMyComputer();
    return tmpState;
    // info Super Agent 独立窗口入口：打开 vendored OSA 窗口（单例）
  } else if (action.type == 'OSAAGENT') {
    void window.electron?.osa.openWindow();
    return tmpState;
  } else if (action.type == 'EDGELINK') {
    // info 浏览器链接入口：统一交给 Edge 独立窗口（未开则开窗并载入目标，已开则新建标签页）
    const rawPayload =
      typeof action.payload === 'string' ? action.payload.trim() : '';
    if (!rawPayload) {
      void window.electron?.edge.openWindow();
    } else {
      const targetUrl = rawPayload.startsWith('http')
        ? rawPayload
        : 'https://www.bing.com/search?q=' + encodeURIComponent(rawPayload);
      void window.electron?.edge.openWindow({ url: targetUrl });
    }
    return tmpState;
  } else if (action.type == 'MSEDGE') {
    // info 浏览器应用入口：打开 Edge 独立窗口（内嵌假窗口已下线，不再改动 apps.edge 显示态）
    void window.electron?.edge.openWindow();
    return tmpState;
  } else if (action.type == 'EDGE_UPDATE_TABS') {
    const obj = { ...tmpState['edge'] };
    obj.tabs = action.payload.tabs;
    obj.activeTabId = action.payload.activeTabId;
    tmpState['edge'] = obj;
    return tmpState;
  } else if (action.type == 'SHOWDSK') {
    const keys = Object.keys(tmpState);

    for (let i = 0; i < keys.length; i++) {
      const obj2 = tmpState[keys[i]];
      if (obj2.hide == false) {
        obj2.max = false;
        if (obj2.z == tmpState.hz) {
          tmpState.hz -= 1;
        }
        obj2.z = -1;
        tmpState[keys[i]] = obj2;
      }
    }

    return tmpState;
  } else if (action.type == 'EXTERNAL') {
    window.open(action.payload, '_blank');
  } else if (action.type == 'OPENTERM') {
    const obj = { ...tmpState['terminal'] };
    obj.dir = action.payload;

    obj.size = 'full';
    obj.hide = false;
    obj.max = true;
    tmpState.hz += 1;
    obj.z = tmpState.hz;
    tmpState['terminal'] = obj;
    return tmpState;
  } else if (action.type == 'OPEN-PROJECT-DESK') {
    const obj = { ...tmpState['project'] };
    obj.params = action.params;

    obj.size = 'full';
    obj.hide = false;
    obj.max = true;
    tmpState.hz += 1;
    obj.z = tmpState.hz;
    tmpState['project'] = obj;
    return tmpState;
  } else if (action.type == 'ADDAPP') {
    tmpState[action.payload.icon] = action.payload;
    tmpState[action.payload.icon].size = 'full';
    tmpState[action.payload.icon].hide = true;
    tmpState[action.payload.icon].max = null;
    tmpState[action.payload.icon].z = 0;

    return tmpState;
  } else if (action.type == 'DELAPP') {
    delete tmpState[action.payload];
    return tmpState;
  } else if (action.type == 'MINAPP') {
    window.electron?.ipcRenderer.sendMessage(IpcMainKey.MinMainWindow);
  } else if (action.type == 'OPEN-MAX-APP') {
    window.electron?.ipcRenderer.sendMessage(IpcMainKey.MaxMainWindow);
  } else if (action.type == 'CLOSEAPP') {
    setTimeout(() => {
      window.electron?.ipcRenderer.sendMessage(IpcMainKey.ExitMainWindow);
    }, 500);
  } else {
    // info 常规app在此处逻辑处理
    const keys = Object.keys(state);
    for (let i = 0; i < keys.length; i++) {
      const obj3 = state[keys[i]];
      if (obj3.action == action.type) {
        tmpState = { ...state };
        if (action.payload == 'restParams') {
          obj3.params = undefined;
        } else if (action.payload == 'full') {
          obj3.size = 'full';
          obj3.hide = false;
          obj3.max = true;
          tmpState.hz += 1;
          obj3.z = tmpState.hz;
          if (action.params) {
            obj3.params = action.params;
          }
        } else if (action.payload == 'close') {
          obj3.hide = true;
          obj3.max = null;
          obj3.z = -1;
          obj3.params = undefined;
          tmpState.hz -= 1;
        } else if (action.payload == 'mxmz') {
          obj3.size = ['mini', 'full'][obj3.size != 'full' ? 1 : 0];
          obj3.hide = false;
          obj3.max = true;
          tmpState.hz += 1;
          obj3.z = tmpState.hz;
          if (action.params) {
            obj3.params = action.params;
          }
        } else if (action.payload == 'togg') {
          if (obj3.z != tmpState.hz) {
            obj3.hide = false;
            if (!obj3.max) {
              tmpState.hz += 1;
              obj3.z = tmpState.hz;
              obj3.max = true;
            } else {
              obj3.z = -1;
              obj3.max = false;
            }
          } else {
            obj3.max = !obj3.max;
            obj3.hide = false;
            if (obj3.max) {
              tmpState.hz += 1;
              obj3.z = tmpState.hz;
            } else {
              obj3.z = -1;
              tmpState.hz -= 1;
            }
          }
          if (action.params) {
            obj3.params = action.params;
          }
        } else if (action.payload == 'mnmz') {
          obj3.max = false;
          obj3.hide = false;
          if (obj3.z == tmpState.hz) {
            tmpState.hz -= 1;
          }
          obj3.z = -1;
          if (action.params) {
            obj3.params = action.params;
          }
        } else if (action.payload == 'resize') {
          obj3.size = 'cstm';
          obj3.hide = false;
          obj3.max = true;
          if (obj3.z != tmpState.hz) tmpState.hz += 1;
          obj3.z = tmpState.hz;
          obj3.dim = action.dim ?? obj3.dim;
          if (action.params) {
            obj3.params = action.params;
          }
        } else if (action.payload == 'front') {
          obj3.hide = false;
          obj3.max = true;
          // 按当前最大层级置顶，避免 hz 落后时窗口仍落在后面
          const topZ = Object.keys(tmpState).reduce((max, key) => {
            const item = tmpState[key] as { z?: number } | number | undefined;
            const value =
              item && typeof item === 'object' && typeof item.z === 'number'
                ? item.z
                : Number.NEGATIVE_INFINITY;
            return Math.max(max, value);
          }, Number.NEGATIVE_INFINITY);
          if (obj3.z <= topZ) {
            tmpState.hz = topZ + 1;
            obj3.z = tmpState.hz;
          }
          if (action.params) {
            obj3.params = action.params;
          }
        } else if (action.payload == 'clearParams') {
          obj3.params = undefined;
        }

        tmpState[keys[i]] = obj3;
        return tmpState;
      }
    }
  }

  return state;
};

export default appReducer;