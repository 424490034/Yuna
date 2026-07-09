import { desktopApps, AllApps } from '../utils/afApps';

export type DesktopDefState = {
  apps: AllApps[];
  hide: boolean;
  systemIconHide: boolean;
  size: number;
  sort: string;
  abOpen: boolean;
};

const defState: DesktopDefState = {
  apps: desktopApps,
  hide: false,
  systemIconHide: false,
  size: 1,
  sort: 'none',
  abOpen: false,
};

const deskReducer = (state = defState, action: { type: string; payload?: unknown }) => {
  switch (action.type) {
    case 'DESKREM': {
      const filteredApps = state.apps.filter((x) => x.name != action.payload);

      window.localStorage.setItem('desktop', JSON.stringify(filteredApps.map((x) => x.name)));
      return { ...state, apps: filteredApps };
    }
    case 'DESKADD': {
      const addedApps = [...state.apps];
      addedApps.push(action.payload as AllApps);

      window.localStorage.setItem('desktop', JSON.stringify(addedApps.map((x) => x.name)));
      return { ...state, apps: addedApps };
    }
    case 'DESKHIDE':
      return {
        ...state,
        hide: true,
      };
    case 'DESKSHOW':
      return {
        ...state,
        hide: false,
      };
    case 'DESKTOGG':
      return {
        ...state,
        hide: !state.hide,
      };
    case 'SYSTEMDESKHIDE':
      return {
        ...state,
        systemIconHide: true,
      };
    case 'SYSTEMDESKSHOW':
      return {
        ...state,
        systemIconHide: false,
      };
    case 'SYSTEMDESKTOGG':
      return {
        ...state,
        systemIconHide: !state.systemIconHide,
      };
    case 'DESKSIZE':
      return {
        ...state,
        size: action.payload,
      };
    case 'DESKSORT':
      return {
        ...state,
        sort: action.payload || 'none',
      };
    case 'DESKABOUT':
      return {
        ...state,
        abOpen: action.payload,
      };
    default:
      return state;
  }
};

export default deskReducer;
