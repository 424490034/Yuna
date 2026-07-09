import store from '../reducers';
import { dfApps } from './afApps';
import { gene_name } from '../consts/apps';
import { MenuDefState } from '../reducers/menu';

export const strip = function (text: string, replace: string) {
  let i = 0,
    j = text.length - 1;
  while (text[i] === replace) i++;
  while (text[j] === replace) j--;
  return text.slice(i, j + 1);
};

export const count = function (text: string, replace: string) {
  let result = 0,
    i = 0;
  for (i; i < text.length; i++) if (text[i] == replace) result++;
  return result;
};

export const dispatchAction = (event: React.SyntheticEvent<HTMLElement>) => {
  const target = event.currentTarget;
  const action = {
    type: target.dataset.action,
    payload: target.dataset.payload,
  };

  if (action.type) {
    store.dispatch(action);
  }
};

type DesktopAppRecord = {
  action: string;
  payload?: string;
  icon?: string;
  pwa?: boolean;
  name: string;
};

type FileOpenItem = {
  type?: string;
  id?: string;
};

type StoredSetting = {
  person: {
    theme: string;
  };
};

export const refresh = (pl: string, menu: MenuDefState) => {
  const deskOptions = menu.menus.desk[0]?.opts;
  if (deskOptions?.[4]?.check) {
    const desktopState = (
      store.getState() as {
        desktop: { hide: boolean; systemIconHide: boolean };
      }
    ).desktop;
    const prevHide = desktopState?.hide;
    const prevSysHide = desktopState?.systemIconHide;
    if (!prevHide) {
      store.dispatch({ type: 'DESKHIDE' });
    }
    if (!prevSysHide) {
      store.dispatch({ type: 'SYSTEMDESKHIDE' });
    }
    setTimeout(() => {
      if (!prevHide) {
        store.dispatch({ type: 'DESKSHOW' });
      }
      if (!prevSysHide) {
        store.dispatch({ type: 'SYSTEMDESKSHOW' });
      }
    }, 100);
  }
};

export const changeIconSize = (size: string, menu: MenuDefState) => {
  const tmpMenu = { ...menu };
  const deskOptions = tmpMenu.menus.desk[0]?.opts;
  if (!deskOptions) {
    return;
  }
  deskOptions[0].dot = false;
  deskOptions[1].dot = false;
  deskOptions[2].dot = false;
  let isize = 1;

  if (size === 'large') {
    deskOptions[0].dot = true;
    isize = 1.5;
  } else if (size === 'medium') {
    deskOptions[1].dot = true;
    isize = 1.2;
  } else {
    deskOptions[2].dot = true;
  }

  refresh('', tmpMenu);
  store.dispatch({ type: 'DESKSIZE', payload: isize });
  store.dispatch({ type: 'MENUCHNG', payload: tmpMenu });
};

export const systemDeskHide = (_: string, menu: MenuDefState) => {
  const tmpMenu = { ...menu };
  if (tmpMenu.menus.desk[0].opts?.[5].check !== undefined) {
    tmpMenu.menus.desk[0].opts[5].check ^= 1;
  }

  store.dispatch({ type: 'SYSTEMDESKTOGG' });
  store.dispatch({ type: 'MENUCHNG', payload: tmpMenu });
};

export const deskHide = (_: string, menu: MenuDefState) => {
  const tmpMenu = { ...menu };
  if (tmpMenu.menus.desk[0].opts?.[4].check !== undefined) {
    tmpMenu.menus.desk[0].opts[4].check ^= 1;
  }

  store.dispatch({ type: 'DESKTOGG' });
  store.dispatch({ type: 'MENUCHNG', payload: tmpMenu });
};

export const changeSort = (sort: string, menu: MenuDefState) => {
  const tmpMenu = { ...menu };
  if (!tmpMenu.menus.desk[1].opts) {
    // info join
    return;
  }
  tmpMenu.menus.desk[1].opts[0].dot = false;
  tmpMenu.menus.desk[1].opts[1].dot = false;
  tmpMenu.menus.desk[1].opts[2].dot = false;
  if (sort == 'name') {
    tmpMenu.menus.desk[1].opts[0].dot = true;
  } else if (sort == 'size') {
    tmpMenu.menus.desk[1].opts[1].dot = true;
  } else {
    tmpMenu.menus.desk[1].opts[2].dot = true;
  }

  refresh('', tmpMenu);
  store.dispatch({ type: 'DESKSORT', payload: sort });
  store.dispatch({ type: 'MENUCHNG', payload: tmpMenu });
};

export const changeTaskAlign = (align: string, menu: MenuDefState) => {
  const tmpMenu = { ...menu };
  if (!tmpMenu.menus.task?.[0]?.opts) {
    // info join
    return;
  }
  if (tmpMenu.menus.task[0].opts[align == 'left' ? 0 : 1].dot) return;

  tmpMenu.menus.task[0].opts[0].dot = false;
  tmpMenu.menus.task[0].opts[1].dot = false;

  if (align == 'left') {
    tmpMenu.menus.task[0].opts[0].dot = true;
  } else {
    tmpMenu.menus.task[0].opts[1].dot = true;
  }

  store.dispatch({ type: 'TASKTOG' });
  store.dispatch({ type: 'MENUCHNG', payload: tmpMenu });
};

export const performApp = (
  act: string,
  menu: { dataset: { action: string; payload: string } },
) => {
  const data = {
    type: menu.dataset.action,
    payload: menu.dataset.payload,
  };

  if (act == 'open') {
    if (data.type) store.dispatch(data);
  } else if (act == 'delshort') {
    if (data.type) {
      const apps = store.getState().apps as unknown as Record<
        string,
        DesktopAppRecord
      >;
      const appKey = Object.keys(apps).find(
        (x) =>
          apps[x].action == data.type ||
          (apps[x].payload == data.payload && apps[x].payload != null),
      );
      const app = appKey ? apps[appKey] : undefined;
      if (app) {
        store.dispatch({ type: 'DESKREM', payload: app.name });
      }
    }
  }
};

export const delApp = (
  act: string,
  menu: { dataset: { action: string; payload: string } },
) => {
  const data = {
    type: menu.dataset.action,
    payload: menu.dataset.payload,
  };

  if (act == 'delete') {
    if (data.type) {
      const apps = store.getState().apps as unknown as Record<
        string,
        DesktopAppRecord
      >;
      const appKey = Object.keys(apps).find((x) => apps[x].action == data.type);
      if (appKey) {
        const app = apps[appKey];
        if (app?.pwa == true) {
          store.dispatch({ type: app.action, payload: 'close' });
          store.dispatch({ type: 'DELAPP', payload: app.icon });

          let installed: string | null =
            window.localStorage.getItem('installed');
          if (!installed) installed = '[]';

          const parsedInstalled = JSON.parse(installed) as { icon: string }[];
          const filteredInstalled = parsedInstalled.filter(
            (x) => x.icon != app.icon,
          );
          window.localStorage.setItem(
            'installed',
            JSON.stringify(filteredInstalled),
          );

          store.dispatch({ type: 'DESKREM', payload: app.name });
        }
      }
    }
  }
};

export const installApp = (data: Record<string, unknown> & { name: string }) => {
  const app = { ...data, type: 'app', pwa: true, action: gene_name() };

  let installed: string | null = window.localStorage.getItem('installed');
  if (!installed) installed = '[]';

  const parsedInstalled = JSON.parse(installed) as Record<string, unknown>[];
  parsedInstalled.push(app);
  window.localStorage.setItem('installed', JSON.stringify(parsedInstalled));

  let desk: string | null = window.localStorage.getItem('desktop');
  if (!desk) desk = JSON.stringify(dfApps.desktop);
  else desk = JSON.parse(desk) as string;

  const deskArr = (
    typeof desk === 'string' ? JSON.parse(desk) : desk
  ) as string[];
  deskArr.push(app.name);
  window.localStorage.setItem('desktop', JSON.stringify(deskArr));

  store.dispatch({ type: 'ADDAPP', payload: app });
  store.dispatch({ type: 'DESKADD', payload: app });
  store.dispatch({ type: 'WNSTORE', payload: 'mnmz' });
};

export const getTreeValue = (
  obj: Record<string, unknown>,
  path: string | null,
) => {
  if (path == null) return false;

  let tdir: Record<string, unknown> = { ...obj };
  const pathArr = path.split('.');
  for (let i = 0; i < pathArr.length; i++) {
    tdir = tdir[pathArr[i]] as Record<string, unknown>;
  }

  return tdir;
};

export const changeTheme = () => {
  const thm =
    (store.getState() as { setting: { person: { theme: string } } }).setting
      .person.theme === 'light'
      ? 'dark'
      : 'light';
  const icon = thm == 'light' ? 'sun' : 'moon';

  document.body.dataset.theme = thm;
  store.dispatch({ type: 'STNGTHEME', payload: thm });
  store.dispatch({ type: 'PANETHEM', payload: icon });
  // info 取消壁纸重置
  // store.dispatch({ type: 'WALLSET', payload: thm == 'light' ? 0 : 1 });
};

// info 暂时注释
const loadWidget = async () => {
  const tmpWdgt = {
    ...store.getState().widpane,
  };

  // console.log('fetching ON THIS DAY');
  // var wikiurl = 'https://en.wikipedia.org/api/rest_v1/feed/onthisday/events';
  // await axios
  //   .get(`${wikiurl}/${date.getMonth()}/${date.getDay()}`)
  //   .then((res) => res.data)
  //   .then((data) => {
  //     var event = data.events[Math.floor(Math.random() * data.events.length)];
  //     date.setYear(event.year);

  //     tmpWdgt.data.date = date.toLocaleDateString('zh-CN', {
  //       year: 'numeric',
  //       month: 'short',
  //       day: 'numeric',
  //     });

  //     tmpWdgt.data.event = event;
  //   })
  //   .catch((error) => {});

  // console.log('fetching NEWS');
  // await axios
  //   .get('https://github.win11react.com/api-cache/news.json')
  //   .then((res) => res.data)
  //   .then((data) => {
  //     var newsList: any = [];
  //     data['articles'].forEach((e: any) => {
  //       e.title = e['title'].split(`-`).slice(0, -1).join(`-`).trim();
  //       newsList.push(e);
  //     });
  //     tmpWdgt.data.news = newsList;
  //   })
  //   .catch((error) => {});

  store.dispatch({
    type: 'WIDGREST',
    payload: tmpWdgt,
  });
};

export const loadSettings = () => {
  let sett = JSON.parse(
    window.localStorage.getItem('setting') || '{}',
  ) as Partial<StoredSetting>;

  if (sett.person == null) {
    sett = JSON.parse(JSON.stringify(store.getState().setting)) as StoredSetting;
    if (
      window.matchMedia &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
    ) {
      sett.person = { ...sett.person, theme: 'dark' };
    }
  }

  if (sett.person?.theme != 'light') changeTheme();

  store.dispatch({ type: 'SETTLOAD', payload: sett });
  if ((process as unknown as NodeJS.Process).env.NODE_ENV != 'development') {
    loadWidget();
  }
};

// mostly file explorer
export const handleFileOpen = (id: string) => {
  // handle double click open
  const item = store.getState().files.data.getId(id) as FileOpenItem | undefined;
  if (item != null) {
    if (item.type == 'folder') {
      store.dispatch({ type: 'FILEDIR', payload: item.id });
    }
  }
};
