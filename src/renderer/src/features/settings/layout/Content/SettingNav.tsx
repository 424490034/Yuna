import React, { useCallback, useState } from 'react';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../../../reducers';
import { MenuDict } from '../../consts/menuDict';
import { SettingsMenu } from '../../types';
import SettingsData from '../../../../consts/settingsData';

type NavProps = {
  nav: string;
  page: string;
  onSetPage: (data: string) => void;
  systemSearch?: string;
  onSystemSearch: (data: string) => void;
};

export const SettingNav = ({
  nav,
  page,
  onSetPage,
  systemSearch,
  onSystemSearch,
}: NavProps) => {
  const [menu, setMenu] = useState<SettingsMenu>(SettingsData);

  const userName = useSelector(
    (state: AllReducers) => state.setting.person.name
  );

  const handleSearch = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const {
        target: { value },
      } = e;

      const keys = Object.keys(SettingsData).map((item) => ({
        name: MenuDict[item as keyof typeof MenuDict],
        value: item,
      }));

      const filterMenus = keys.filter((item) => {
        return item.name.indexOf(value) !== -1;
      });

      const newMenu = filterMenus.reduce((acc, pur) => {
        return {
          ...acc,
          [pur.value]: SettingsData[pur.value as keyof typeof SettingsData],
        };
      }, {});

      onSystemSearch(value);
      setMenu(newMenu as SettingsMenu);
    },
    [onSystemSearch]
  );

  return (
    <nav className={nav}>
      <div className="nav_top">
        <div className="account" onClick={() => onSetPage('Accounts')}>
          <img
            src="img/settings/defAccount.webp"
            alt=""
            height={60}
            width={60}
          />
          <div>
            <p>{userName}</p>
            <p>本地账户</p>
          </div>
        </div>
        <input
          value={systemSearch}
          type="text"
          className="search"
          placeholder="查找设置 "
          name="search"
          onChange={handleSearch}
        />
      </div>
      <div className="nav_bottom win11Scroll">
        {Object.keys(menu).map((e) => {
          return (
            <div
              key={e}
              className={`navLink ${e === page ? 'selected' : ''}`}
              onClick={() => {
                // avoid inline functions
                onSetPage(e);
              }}
            >
              <img
                src={`img/settings/${e}.webp`}
                alt=""
                height={16}
                width={16}
              />
              {MenuDict[e as keyof typeof MenuDict]}
            </div>
          );
        })}
        <div className="marker"></div>
      </div>
    </nav>
  );
};
