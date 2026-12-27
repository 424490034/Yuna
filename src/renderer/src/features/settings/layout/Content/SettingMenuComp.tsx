import React from 'react';
import { Icon, Image } from '../../../../components/General';
import { SettingSubMenuType } from '../../types';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../../../reducers';
import { SettingMenuType } from '../../consts/menuSystemType';
import { SettingsPagesComp } from '../../pages';
import { SettingsMenuKeys } from '../../../../consts/settingsData/SettingsMenuKeys';
import { useSettingConfigContext } from '../../providers/useSettingConfig';
import { IconPack } from '../../../../components/Icon';
import { IIconProps } from '@icon-park/react/lib/runtime';
import {
  ShortcutCard,
  ShortcutCardParamsProps,
} from '../../components/ShortcutCard';
import { ShortcutInlineCard } from '../../components/ShortcutInlineCard';
import { BuiltinShortcutInlineCard } from '../../components/BuiltinShortcutInlineCard';

type MenuCompProps = {
  e: SettingSubMenuType;
  i: number;
};

export const SettingMenuComp = ({ e, i }: MenuCompProps) => {
  const { onSetPage, onWallAndTheme, onToChildMenu, childMenu } =
    useSettingConfigContext();
  // info 壁纸store
  const wall = useSelector((state: AllReducers) => state.wallpaper);

  switch (e.type) {
    case SettingMenuType.SysTop:
      return (
        <div key={i} className={e.type}>
          <div className="left">
            <img src="img/settings/update.png" alt="" className="device_img" />
            <div className="column_device">
              <p className="device_name">Yuna 软件更新</p>
              <p className="device_model">检查新版本、下载并选择何时重启</p>
            </div>
          </div>
          <div className="right">
            <button
              type="button"
              className="column"
              onClick={() => onSetPage('Windows Update')}
            >
              <p>查看系统更新</p>
            </button>
          </div>
        </div>
      );
    case SettingMenuType.PersonaliseTop:
      return (
        <div key={i} className="personaliseTop">
          <img className="mainImg" src={`img/wallpaper/${wall.src}`} alt="" />
          <div>
            <h3>选择要应用的主题</h3>
            <div className="bgBox">
              {wall.themes.map((e, i) => {
                return (
                  <Image
                    key={i}
                    className={wall.src.includes(e) ? 'selected' : ''}
                    src={`img/wallpaper/${e}/img0.jpg`}
                    ext
                    onClick={onWallAndTheme}
                    click="WALLSET"
                    payload={`${e}/img0.jpg`}
                  />
                );
              })}
            </div>
          </div>
        </div>
      );
    case SettingMenuType.SubHeading:
    case SettingMenuType.Spacer:
      return (
        <div key={i} className={e.type}>
          {e.name}
        </div>
      );
    case SettingMenuType.Tile:
    case SettingMenuType.TilSquare:
    case SettingMenuType.TileThinBlue:
      return (
        <div
          key={e.name}
          className={e.type}
          onClick={() => {
            if (childMenu && e.name && e.menuKey) {
              onToChildMenu(childMenu, e);
            }
          }}
        >
          <span className="settingsIcon">{e.icon as string}</span>
          <div>
            <p>{e.name}</p>
            <p className="tile_desc">{e.desc}</p>
          </div>
        </div>
      );
    case SettingMenuType.TileIconPack:
      return (
        <div
          key={e.name}
          className="tile"
          onClick={() => {
            if (childMenu && e.name && e.menuKey) {
              onToChildMenu(childMenu, e);
            }
          }}
        >
          {e.icon && (
            <span className="settingsIcon">
              <IconPack
                Comp={e.icon as React.FunctionComponent<IIconProps>}
                size={20}
                style={{
                  margin: '0 21px 0 17.5px',
                }}
              />
            </span>
          )}
          <div>
            <p>{e.name}</p>
            <p className="tile_desc">{e.desc}</p>
          </div>
        </div>
      );
    case SettingMenuType.TileImageIcon:
      return (
        <div
          key={e.name}
          className="tile"
          onClick={() => {
            if (childMenu && e.name && e.menuKey) {
              onToChildMenu(childMenu, e);
            }
          }}
        >
          {e.icon && (
            <span className="settingsIcon">
              <img
                src={e.icon as string}
                style={{
                  width: 20,
                  height: 20,
                }}
              />
            </span>
          )}
          <div>
            <p>{e.name}</p>
            <p className="tile_desc">{e.desc}</p>
          </div>
        </div>
      );
    case SettingMenuType.TileApp:
      return (
        <div
          key={e.name}
          className="tile"
          onClick={() => {
            if (childMenu && e.name && e.menuKey) {
              onToChildMenu(childMenu, e);
            }
          }}
        >
          <Icon className="settingsIcon" src={e.icon as string} width={20} />
          <div>
            <p>{e.name}</p>
            <p className="tile_desc">{e.desc}</p>
          </div>
        </div>
      );
    case SettingMenuType.ShortcutApp:
      return (
        <ShortcutCard
          key={e.name}
          menuKey={e.menuKey as SettingsMenuKeys}
          menu={e as SettingSubMenuType<ShortcutCardParamsProps>}
          onToChildMenu={onToChildMenu}
        />
      );
    case SettingMenuType.ShortcutInlineApp:
      return (
        <ShortcutInlineCard
          key={e.name}
          menuKey={e.menuKey as SettingsMenuKeys}
          menu={e as SettingSubMenuType<ShortcutCardParamsProps>}
          onToChildMenu={onToChildMenu}
        />
      );
    case SettingMenuType.BuiltinShortcutInlineApp:
      return (
        <BuiltinShortcutInlineCard
          key={e.name}
          menuKey={e.menuKey as SettingsMenuKeys}
          menu={e as SettingSubMenuType<ShortcutCardParamsProps>}
          onToChildMenu={onToChildMenu}
        />
      );
    case SettingMenuType.CustomComp:
      return (
        <SettingsPagesComp
          key={e.name}
          menuKey={e.menuKey as SettingsMenuKeys}
          menu={e}
          onToChildMenu={onToChildMenu}
        />
      );
    default:
      return;
  }
};
