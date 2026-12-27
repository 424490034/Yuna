import React from 'react';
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
              onSetPage={onSetPage}
              onWallAndTheme={handleWallAndTheme}
              onSetNav={onSetNav}
            />
          )
        );
      })}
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
