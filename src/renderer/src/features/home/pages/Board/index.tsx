/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { useDispatch, useSelector } from 'react-redux';
import { ErrorFallback } from '../../../../components/ErrorFallback';

import ActMenu from '../../../../components/menu';
import {
  BandPane,
  CalnWid,
  DesktopApp,
  SidePane,
  StartMenu,
  WidPane,
} from '../../../../components/start';
import Taskbar from '../../../../components/taskbar';
import {
  Background,
  BootScreen,
  LockScreen,
} from '../../../../components/containers/background';

import { loadSettings } from '../../../../utils';
import { AllReducers } from '../../../../reducers';
import * as Applications from '../../../../components/containers/applications';
import * as Drafts from '../../../../components/containers/applications/draft';
import { WallpaperPage } from '../../../wallpaper';
import { useSystemInfoConfigContext } from '../../../../providers/systemInfo';
import { useSystemContextmenu } from '../../../../hooks/useSystemContextmenu';

export function BoardPage() {
  const { loading: systemLoading } = useSystemInfoConfigContext();
  const apps = useSelector((state: AllReducers) => state.apps);
  const wall = useSelector((state: AllReducers) => state.wallpaper);
  const dispatch = useDispatch();

  const [, { onRegisterSystemOpenFile }] = useSystemContextmenu();

  const afterMath = (event: any) => {
    const ess = [
      ['START', 'STARTHID'],
      ['BAND', 'BANDHIDE'],
      ['PANE', 'PANEHIDE'],
      ['WIDG', 'WIDGHIDE'],
      ['CALN', 'CALNHIDE'],
      ['MENU', 'MENUHIDE'],
    ];

    let actionType = '';
    try {
      actionType = event.target.dataset.action || '';
    } catch (err) {
      return err;
    }

    const actionType0 = getComputedStyle(event.target).getPropertyValue(
      '--prefix'
    );

    ess.forEach((item) => {
      if (!actionType.startsWith(item[0]) && !actionType0.startsWith(item[0])) {
        dispatch({
          type: item[1],
        });
      }
    });
  };

  window.oncontextmenu = (e: any) => {
    afterMath(e);
    e.preventDefault();
    // dispatch({ type: 'GARBAGE'});
    const data: any = {
      top: e.clientY,
      left: e.clientX,
    };

    if (e.target.dataset.menu != null) {
      data.menu = e.target.dataset.menu;
      data.attr = e.target.attributes;
      data.dataset = e.target.dataset;

      dispatch({
        type: 'MENUSHOW',
        payload: data,
      });
    }
  };

  window.onclick = afterMath;

  window.onload = () => {
    dispatch({ type: 'WALLBOOTED' });
  };

  useEffect(() => {
    if (!window.onstart) {
      // window.electron.childIpcRenderer.sendSsStartWin();
      onRegisterSystemOpenFile();
      loadSettings();
      window.onstart = setTimeout(() => {
        // console.log("prematurely loading ( ﾉ ﾟｰﾟ)ﾉ");
        dispatch({ type: 'WALLBOOTED' });
      }, 2000);
    }
  }, [dispatch, onRegisterSystemOpenFile]);

  if (window.location.search === '?hashRouter=wallpaper') {
    return <WallpaperPage />;
  }

  return (
    <div className="App">
      <ErrorBoundary FallbackComponent={ErrorFallback}>
        {systemLoading || !wall.booted ? <BootScreen dir={wall.dir} /> : null}
        {wall.locked ? <LockScreen dir={wall.dir} /> : null}
        <div className="appwrap">
          <Background />
          <div className="desktop" data-menu="desk">
            <DesktopApp />
            {Object.keys(Applications).map((key, idx) => {
              const WinApp = Applications[key as keyof typeof Applications];
              return <WinApp key={idx} />;
            })}
            {Object.keys(apps)
              .filter((x) => x != 'hz')
              .map((key) => apps[key])
              .map((app: any, i) => {
                if (app.pwa) {
                  const WinApp = Drafts[app.data.type as keyof typeof Drafts];
                  return <WinApp key={i} icon={app.icon} {...app.data} />;
                }
              })}
            <StartMenu />
            <BandPane />
            <SidePane />
            <WidPane />
            <CalnWid />
          </div>
          <Taskbar />
          <ActMenu />
        </div>
      </ErrorBoundary>
    </div>
  );
}
