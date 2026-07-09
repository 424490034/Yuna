import React, { useCallback, useMemo, useState } from 'react';
import { SwitchTransition, CSSTransition } from 'react-transition-group';
import { MenuDict } from '../../consts/menuDict';
import styled from 'styled-components';
import {
  SettingsMenu,
  SettingSubChildMenu,
  SettingSubMenuType,
} from '../../types';
import { Color } from '../../../../styles/Color';
import { CSSTransitionLeftClassNames } from '../../../../consts/globalCssNames';
import { SettingsMenuKeys } from '../../../../consts/settingsData/SettingsMenuKeys';
import { SettingMenuComp } from './SettingMenuComp';
import { SettingConfigProvider } from '../../providers/useSettingConfig';
import SettingsData from '../../../../consts/settingsData';

type SubMenusProps = {
  menuKey: keyof typeof MenuDict;
  updating: boolean;
  upModalOpen: boolean;
  onSetUpdating: (data: boolean) => void;
  onSetPage: (data: string) => void;
  onSetupModalOpen: (data: boolean) => void;
  onWallAndTheme: (e: React.MouseEvent<HTMLDivElement, MouseEvent>) => void;
  onSetNav: (data: string) => void;
};

export const SubMenus = ({
  menuKey,
  onSetPage,
  updating,
  onWallAndTheme,
  onSetUpdating,
  onSetupModalOpen,
  onSetNav,
}: SubMenusProps) => {
  const [childMenu, setChildMenu] = useState<SettingSubChildMenu>({
    menuKey: [],
    name: [],
    childMenu: false,
  });

  const handleReset = useCallback(() => {
    setChildMenu({
      menuKey: [],
      name: [],
      childMenu: false,
    });
  }, []);

  const handleToChildMenu = useCallback(
    (childMenu: SettingSubChildMenu, menu: SettingSubMenuType) => {
      if (menu.name && menu.menuKey) {
        setChildMenu({
          menuKey: [...childMenu.menuKey, menu.menuKey],
          name: [...childMenu.name, menu.name],
          childMenu:
            (menu.childMenu as unknown as SettingSubMenuType[]) || false,
        });
      }
    },
    []
  );

  const menuJoinKey = useMemo(() => {
    return childMenu.menuKey.length >= 1;
  }, [childMenu.menuKey]);

  const menusList = useMemo(() => {
    if (childMenu.menuKey.length > 0) {
      if (Array.isArray(childMenu)) {
        return childMenu.childMenu || [];
      }
      return childMenu.childMenu || [];
    }

    return (SettingsData as SettingsMenu)[menuKey as keyof SettingsMenu];
  }, [childMenu, menuKey]);

  const findMenuByKey = useCallback(
    (
      tree: SettingSubMenuType[],
      targetKey: string
    ): SettingSubMenuType | null => {
      for (const item of tree) {
        if (item.menuKey === targetKey) {
          return item; // 找到匹配的对象
        }
        if (item.childMenu) {
          const result = findMenuByKey(item.childMenu, targetKey);
          if (result) {
            return result; // 如果在子菜单中找到，直接返回
          }
        }
      }
      return null; // 如果未找到，返回 null
    },
    []
  );

  const findMenuPath = useCallback(
    (
      tree: SettingSubMenuType[],
      targetKey: string,
      path: SettingSubMenuType[] = []
    ): SettingSubMenuType[] => {
      for (const item of tree) {
        const currentPath = [...path, item]; // 将当前节点加入路径
        if (item.menuKey === targetKey) {
          return currentPath; // 找到目标节点，返回路径
        }
        if (item.childMenu) {
          const result = findMenuPath(item.childMenu, targetKey, currentPath);
          if (result.length > 0) {
            return result; // 子菜单中找到，返回路径
          }
        }
      }
      return []; // 未找到返回空数组
    },
    []
  );

  const handleToCustomMenus = useCallback(
    (menuKey: SettingsMenuKeys) => {
      let result: SettingSubMenuType[] = [];
      for (const key in SettingsData) {
        result = findMenuPath(SettingsData[key], menuKey);
        if (result.length > 0) break; // 如果找到路径，停止继续查找
      }
      const { names, menuKeys } = result.reduce(
        (
          acc: {
            names: string[];
            menuKeys: SettingsMenuKeys[];
          },
          pur: SettingSubMenuType
        ) => {
          const nameList: string[] = [];
          const menuKeyList: SettingsMenuKeys[] = [];
          if (pur.name) {
            nameList.push(pur.name);
          }
          if (pur.menuKey) {
            menuKeyList.push(pur.menuKey);
          }

          return {
            names: [...acc.names, ...nameList],
            menuKeys: [...acc.menuKeys, ...menuKeyList],
          };
        },
        {
          names: [],
          menuKeys: [],
        }
      );

      if (names.length > 0 && menuKeys.length > 0) {
        setChildMenu({
          menuKey: menuKeys,
          name: names,
          childMenu: result[result.length - 1]?.childMenu ?? [],
        });
      }
    },
    [findMenuPath]
  );
  return (
    <main
      onClick={() => {
        onSetNav('');
      }}
    >
      <MenuTitle>
        <div
          onClick={handleReset}
          className={menuJoinKey ? 'disabled_color' : ''}
        >
          {MenuDict[menuKey as keyof typeof MenuDict]}
        </div>
        {menuJoinKey &&
          childMenu.name.map((item, index) => {
            if (item === SettingsMenuKeys.Init) {
              return;
            }
            return (
              <div
                key={index + item}
                className={
                  index !== childMenu.name.length - 1 ? 'disabled_color' : ''
                }
                onClick={() => {
                  if (index !== childMenu.name.length && childMenu.menuKey[index]) {
                    handleToCustomMenus(childMenu.menuKey[index]);
                  }
                }}
              >
                <span className="sub_menu_tile" />
                {item}
              </div>
            );
          })}
      </MenuTitle>
      <SettingConfigProvider
        updating={updating}
        onSetPage={onSetPage}
        onWallAndTheme={onWallAndTheme}
        onSetUpdating={onSetUpdating}
        onSetupModalOpen={onSetupModalOpen}
        onToChildMenu={handleToChildMenu}
        childMenu={childMenu}
      >
        <SwitchTransition>
          <CSSTransition
            key={childMenu?.menuKey.join(',') || 'init'}
            timeout={200}
            classNames={CSSTransitionLeftClassNames}
            unmountOnExit
            appear={false}
          >
            <div className="tilesCont win11Scroll">
              {menusList.map((e, i) => {
                return <SettingMenuComp key={i} e={e} i={i} />;
              })}
            </div>
          </CSSTransition>
        </SwitchTransition>
      </SettingConfigProvider>
    </main>
  );
};

const MenuTitle = styled.h1`
  display: flex;

  .disabled_color {
    color: ${Color.DisableColor};
  }

  .sub_menu_tile {
    font-size: 20px;

    &::after {
      content: '>';
      transform: scaleY(2);
      font-size: 24px;
      margin: 0 12px;
      color: ${Color.DisableColor};
    }
  }
`;
