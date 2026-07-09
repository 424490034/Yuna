import React, { useCallback, useMemo, useState } from 'react';
import { SettingsPagesCompProps } from '..';
import { SettingMenuComp } from '../../layout/Content/SettingMenuComp';
import { useSystemInfoConfigContext } from '../../../../providers/systemInfo';
import { SettingMenuType } from '../../consts/menuSystemType';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';

type DesktopAppShortcutProps = SettingsPagesCompProps;

export const DesktopAppShortcut = ({ menu }: DesktopAppShortcutProps) => {
  const { desktopInfo } = useSystemInfoConfigContext();

  const [appSearch, setAppSearch] = useState<string>();

  const list = useMemo(() => {
    const lnkFiles = desktopInfo?.lnkFiles ?? [];
    if (appSearch) {
      return lnkFiles
        .filter((item) => item.name && item.name?.indexOf(appSearch) !== -1)
        .map((item) => {
          return {
            type: SettingMenuType.ShortcutInlineApp,
            name: item.name,
            desc: `快捷启动${item.name}`,
            icon: item.iconPath,
            params: {
              shortcutKey: item.lnkPath,
              openLocalImg: true,
            },
          };
        });
    }
    return lnkFiles.map((item) => {
      return {
        type: SettingMenuType.ShortcutInlineApp,
        name: item.name,
        desc: `快捷启动${item.name}`,
        icon: item.iconPath,
        params: {
          shortcutKey: item.lnkPath,
          openLocalImg: true,
        },
      };
    });
  }, [appSearch, desktopInfo?.lnkFiles]);

  const handleSearch = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const {
      target: { value },
    } = e;

    setAppSearch(value);
  }, []);

  return (
    <>
      {(menu.childMenu || []).map((item, index) => {
        return <SettingMenuComp key={index} e={item} i={index} />;
      })}
      <div
        style={{
          margin: '8px 0',
        }}
      >
        <SearchInput
          value={appSearch}
          type="text"
          placeholder="查找应用 "
          name="search"
          className="desktop_search_custom"
          onChange={handleSearch}
        />
      </div>
      {list.map((item, index) => {
        return <SettingMenuComp key={index} e={item} i={index} />;
      })}
    </>
  );
};

const SearchInput = styled.input`
  text-indent: 12px;
  background: white;
  height: 32px;
  width: calc(300px - 32px);
  border: 0;
  border-bottom: 1px solid ${Color.DisableColor};
  border-radius: 4px;
  padding: 8px;
  margin: 8px 16px 20px;
  color: var(--dark-txt);
  transition: all 0.5s;

  &:hover {
    background: rgb(255 255 255 / 33%);
    transition: all 0.5s;
  }
  &:focus {
    border-bottom: 2px solid var(--clrPrm);
    transition: all 0.5s;
  }
  &:focus-visible {
    outline: none;
  }

  &::placeholder {
    color: rgb(var(--txt_clr-rgb) / 66%);
  }
`;
