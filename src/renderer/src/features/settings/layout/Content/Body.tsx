import React, { useState } from 'react';
import { MenuDict } from '../../consts/menuDict';
import { useDispatch, useSelector } from 'react-redux';
import { AllReducers } from '../../../../reducers';
import { changeTheme } from '../../../../utils';
import { SubMenus } from './SubMenus';
import SettingsData from '../../../../consts/settingsData';
import { themeChecker } from '../../../../reducers/wallpaper';

type SettingBodyProps = {
  nav: string;
  page: string;
  onSetPage: (data: string) => void;
  onSetNav: (data: string) => void;
};

export const SettingBody = ({
  nav,
  page,
  onSetPage,
  onSetNav,
}: SettingBodyProps) => {
  const theme = useSelector((state: AllReducers) => state.setting.person.theme);

  const dispatch = useDispatch();

  const [updating, setUpdating] = useState(false);

  const [upModalOpen, setupModalOpen] = useState(false);

  const handleWallAndTheme = (
    e: React.MouseEvent<HTMLDivElement, MouseEvent>,
  ) => {
    const payload = (e.target as HTMLElement).dataset
      .payload as keyof typeof themeChecker;
    const theme_nxt = themeChecker[
        payload.split('/')[0] as keyof typeof themeChecker
      ] as string,
      src = payload;

    if (theme_nxt != theme) {
      changeTheme();
    }

    dispatch({
      type: 'WALLSET',
      payload: src,
    });
  };

  return (
    <>
      {Object.keys(SettingsData).map((e) => {
        return (
          page === e && (
            <SubMenus
              key={e}
              menuKey={e as keyof typeof MenuDict}
              updating={updating}
              upModalOpen={upModalOpen}
              onSetUpdating={setUpdating}
              onSetPage={onSetPage}
              onSetupModalOpen={setupModalOpen}
              onWallAndTheme={handleWallAndTheme}
              onSetNav={onSetNav}
            />
          )
        );
      })}
      {upModalOpen && (
        <>
          <div className="absolute z-30 bg-black bg-opacity-60 h-full w-full top-0 left-0"></div>

          <div
            className="absolute top-[50%] left-[50%] z-50 rounded"
            style={{
              transform: `translateX(-50%) translateY(-50%)`,
              background: `var(--wintheme)`,
              padding: `1.5rem`,
            }}
          >
            <h1
              style={{
                marginBottom: `10px`,
              }}
              className="text-2xl font-semibold"
            >
              需要重新启动
            </h1>
            <p>一些更改将不会生效，直到您重新启动 设备。</p>

            <div
              className="flex"
              style={{
                marginTop: `14px`,
              }}
            >
              <button
                style={{
                  padding: '10px',
                  backgroundColor: 'var(--clrPrm)',
                  color: 'var(--alt-txt)',
                  marginRight: '10px',
                }}
                onClick={() => {
                  // 清理缓存并重新加载页面
                  window.location.href = `${window.location.href}?clearCache=${Math.random()}`;
                }}
                className="flex-1 rounded border-none hover:opacity-95"
              >
                现在重启
              </button>
              <button
                style={{
                  padding: '10px',
                  color: 'var(--sat-txt)',
                }}
                className="flex-1 rounded border"
                onClick={() => {
                  setupModalOpen(false);
                }}
              >
                稍后重新启动
              </button>
            </div>
          </div>
        </>
      )}
      <div className="navMenuBtn" onClick={() => onSetNav(nav ? '' : 'open')}>
        <svg
          xmlns="http://www.w3.org/2000/svg"
          fill="currentColor"
          viewBox="0 0 48 48"
          width={24}
          height={24}
        >
          <path d="M5.5 9a1.5 1.5 0 1 0 0 3h37a1.5 1.5 0 1 0 0-3h-37zm0 13.5a1.5 1.5 0 1 0 0 3h37a1.5 1.5 0 1 0 0-3h-37zm0 13.5a1.5 1.5 0 1 0 0 3h37a1.5 1.5 0 1 0 0-3h-37z" />
        </svg>
      </div>
    </>
  );
};
