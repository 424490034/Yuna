const wps = window.localStorage.getItem('wps') || 0;
const locked = window.localStorage.getItem('locked');

const walls = [
  'default/img0.jpg',
  'dark/img0.jpg',
  'ThemeA/img0.jpg',
  'ThemeA/img1.jpg',
  'ThemeA/img2.jpg',
  'ThemeA/img3.jpg',
  'ThemeB/img0.jpg',
  'ThemeB/img1.jpg',
  'ThemeB/img2.jpg',
  'ThemeB/img3.jpg',
  'ThemeC/img0.jpg',
  'ThemeC/img1.jpg',
  'ThemeC/img2.jpg',
  'ThemeC/img3.jpg',
  'ThemeD/img0.jpg',
  'ThemeD/img1.jpg',
  'ThemeD/img2.jpg',
  'ThemeD/img3.jpg',
  'Su7/img0.jpg',
  'Su7/img1.jpg',
  'Su7/img2.jpg',
  'Su7/img3.jpg',
];

const themes = ['dark', 'ThemeA', 'ThemeB', 'ThemeD', 'ThemeC', 'Su7'];

export const themeChecker = {
  default: 'light',
  dark: 'dark',
  ThemeA: 'dark',
  ThemeB: 'dark',
  ThemeD: 'light',
  ThemeC: 'light',
  Su7: 'light',
};

export type WallpaperState = {
  themes: string[];
  wps: string | number;
  src: string;
  locked: boolean;
  booted: boolean;
  act: string;
  dir: number;
};

const defState: WallpaperState = {
  themes: themes,
  wps: wps,
  src: walls[wps as keyof typeof walls] as string,
  locked: !(locked == 'false'),
  booted:
    false ||
    (process as unknown as NodeJS.Process).env.NODE_ENV == 'development',
  act: '',
  dir: 0,
};

const wallReducer = (state = defState, action: { type: string; payload?: unknown }) => {
  switch (action.type) {
    case 'WALLUNLOCK':
      window.localStorage.setItem('locked', JSON.stringify(false));
      return {
        ...state,
        locked: false,
        dir: 0,
      };
    case 'WALLNEXT': {
      const twps = ((state.wps as number) + 1) % walls.length;
      window.localStorage.setItem('wps', JSON.stringify(twps));
      return {
        ...state,
        wps: twps,
        src: walls[twps],
      };
    }
    case 'WALLALOCK':
      return {
        ...state,
        locked: true,
        dir: -1,
      };
    case 'WALLBOOTED':
      return {
        ...state,
        booted: true,
        dir: 0,
        act: '',
      };
    case 'WALLRESTART':
      return {
        ...state,
        booted: false,
        dir: -1,
        locked: true,
        act: 'restart',
      };
    case 'WALLSHUTDN':
      return {
        ...state,
        booted: false,
        dir: -1,
        locked: true,
        act: 'shutdn',
      };
    case 'WALLSET': {
      const isIndex = !Number.isNaN(parseInt(action.payload as string));
      let wps = 0;
      let src = '';

      if (isIndex) {
        wps = action.payload as number;
        src = walls[action.payload as number];
      } else {
        src = action.payload as string;
        wps = walls.indexOf(action.payload as string);
      }

      return {
        ...state,
        wps: wps,
        src: src,
      };
    }
    default:
      return state;
  }
};

export default wallReducer;
