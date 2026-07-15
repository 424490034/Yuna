import React, { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { useDebouncedCallback } from 'use-debounce';
import { useDispatch, useSelector } from 'react-redux';
import { Icon } from '../../General';
import { ContextMenuKeys } from '../../../consts/contextMenu';
import { WinAppMenuActionType } from '../../../consts/contextMenu/winApp';
import { useOpenDeskApp } from '../../../apis/contextMenu/desktopApp';
import {
  useDesktopControlPanel,
  useDesktopFileExplorer,
  useDesktopMyComputer,
  useDesktopNetwork,
  useDesktopRecycleBin,
} from '../../../apis/desktop';
import { AllReducers } from '../../../reducers';
import { useSystemInfoConfigContext } from '../../../providers/systemInfo';
import { Color } from '../../../styles/Color';

type WinApp = {
  icon: string;
  name?: string;
  type: string;
  action: string;
  payload: string;
  isLocalImg: boolean;
  path: string;
};

export type DeskAppProps = {
  type: string;
  payload: string;
  title: string;
};

const Name = styled.div`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  width: 100%;
`;

const YuanAppLogo = styled.img`
  width: 15px;
  height: 15px;

  position: absolute;
  bottom: 30px;
  right: 10px;
  z-index: 2;
  background-color: ${Color.White};
  border-radius: 50%;
`;

export const DesktopApp: React.FC = () => {
  const [, openDeskApp] = useOpenDeskApp();
  const [, openMyComputer] = useDesktopMyComputer();
  const [, openDesktopRecycleBin] = useDesktopRecycleBin();
  const [, openDesktopFileExplorer] = useDesktopFileExplorer();
  const [, openControlPanel] = useDesktopControlPanel();
  const [, openNetwork] = useDesktopNetwork();

  const customApp = useMemo(
    () => ({
      我的电脑: openMyComputer,
      垃圾回收站: openDesktopRecycleBin,
      资源管理器: openDesktopFileExplorer,
      控制面板: openControlPanel,
      网络中心: openNetwork,
    }),
    [
      openControlPanel,
      openDesktopFileExplorer,
      openDesktopRecycleBin,
      openMyComputer,
      openNetwork,
    ],
  );

  const { desktopInfo } = useSystemInfoConfigContext();
  const dispatch = useDispatch();

  const deskApps = useSelector((state: AllReducers) => {
    const arr = { ...state.desktop };
    const tmpApps = [...arr.apps];

    if (arr.sort === 'name') {
      tmpApps.sort((a, b) => (a.name > b.name ? 1 : b.name > a.name ? -1 : 0));
    } else if (arr.sort === 'size') {
      tmpApps.sort((a, b) => {
        const anm = a.name;
        const bnm = b.name;
        return anm[bnm.charCodeAt(0) % anm.length] >
          bnm[anm.charCodeAt(0) % bnm.length]
          ? 1
          : -1;
      });
    } else if (arr.sort === 'date') {
      tmpApps.sort((a, b) => {
        const anm = a.name;
        const bnm = b.name;
        const anml = anm.length;
        const bnml = bnm.length;
        return anm[(bnml * 13) % anm.length] > bnm[(anml * 17) % bnml]
          ? 1
          : -1;
      });
    }

    arr.apps = tmpApps;
    return arr;
  });

  const clickDispatch = useDebouncedCallback(
    (action: DeskAppProps) => {
      const customFunc = customApp[action.title as keyof typeof customApp];
      if (customFunc) {
        customFunc?.();
      } else if (action.type) {
        dispatch(action);
      }
    },
    200,
    {
      leading: false,
      trailing: true,
    },
  );

  const winDesktopApps = useMemo(() => {
    if (Array.isArray(desktopInfo.lnkFiles)) {
      return desktopInfo.lnkFiles.map((item) => {
        if (item.name === 'Yuna') {
          return {
            icon: 'now_logo',
            name: item.name,
            type: 'winApp',
            action: item.lnkPath,
            payload: WinAppMenuActionType.OpenWinApp,
            isLocalImg: false,
            path: item.lnkPath,
          };
        }
        return {
          icon: item.iconPath?.replaceAll('\\', '/') || 'home',
          name: item.name,
          type: 'winApp',
          action: item.lnkPath,
          payload: WinAppMenuActionType.OpenWinApp,
          isLocalImg: !!item.iconPath,
          path: item.lnkPath,
        };
      });
    }
    return [] as WinApp[];
  }, [desktopInfo.lnkFiles]);

  const handleImgError = useCallback((event: React.SyntheticEvent<HTMLImageElement>) => {
    event.currentTarget.src = '/img/icon/now_logo';
  }, []);

  const handleWinAppDispatch = useDebouncedCallback(
    (app: WinApp) => {
      if (app?.path) {
        openDeskApp({
          data: {
            lnkPath: app.path as string,
          },
        });
      }
    },
    200,
    {
      leading: false,
      trailing: true,
    },
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent<HTMLDivElement, MouseEvent>, params: WinApp) => {
      e.stopPropagation();
      e.preventDefault();
      const dataMenu = e.currentTarget.dataset.menu as string;
      const data = {
        top: e.clientY,
        left: e.clientX,
        menu: dataMenu,
        attr: (e.target as HTMLDivElement).attributes,
        dataset: (e.target as HTMLDivElement).dataset,
        params,
      };
      dispatch({
        type: 'MENUSHOW',
        payload: data,
      });
    },
    [dispatch],
  );

  return (
    <div className="desktopCont">
      {!deskApps.hide &&
        deskApps.apps.map((app, i) => {
          const isShowAppLogo = !customApp[app.name as keyof typeof customApp];
          return (
            <div
              key={i}
              className="dskApp relative"
              tabIndex={0}
              data-action={app.action}
              data-payload={app.payload || 'full'}
              data-name={app.name}
              onDoubleClick={() => {
                clickDispatch({
                  type: app.action as string,
                  payload: app.payload || 'full',
                  title: app.name,
                });
              }}
            >
              <Icon
                className="dskIcon prtclk"
                src={app.icon}
                payload={app.payload || 'full'}
                pr
                width={Math.round(deskApps.size * 36)}
                menu="app"
                customAction={app.action}
              />
              {isShowAppLogo && <YuanAppLogo src="img/icon/now_logo16.png" />}
              <div className="appName">{app.name}</div>
            </div>
          );
        })}

      {!deskApps.systemIconHide &&
        winDesktopApps.map((app, i) => {
          return (
            <div
              data-menu={ContextMenuKeys.WinApp}
              onContextMenu={(e) => handleContextMenu(e, app)}
              key={i}
              className="dskApp"
              tabIndex={0}
              title={app.name}
              onDoubleClick={() => handleWinAppDispatch(app)}
            >
              <Icon
                className="dskIcon prtclk"
                src={app.icon}
                payload={app.payload || 'full'}
                pr
                width={Math.round(deskApps.size * 36)}
                openLocalImg={app.isLocalImg}
                onError={handleImgError}
              />
              <Name
                className="appName"
                data-action={app.action}
                data-payload={app.payload || 'full'}
              >
                {app.name}
              </Name>
            </div>
          );
        })}
    </div>
  );
};

export default DesktopApp;

