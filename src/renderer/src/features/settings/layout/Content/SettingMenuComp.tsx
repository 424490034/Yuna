import React from 'react';
import { Icon, Image } from '../../../../components/General';
import { SettingSubMenuType } from '../../types';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../../../reducers';
import LangSwitch from '../../../../components/containers/applications/apps/assets/Langswitch';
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
  const {
    updating,
    onSetPage,
    onWallAndTheme,
    onSetUpdating,
    onSetupModalOpen,
    onToChildMenu,
    childMenu,
  } = useSettingConfigContext();
  // info 壁纸store
  const wall = useSelector((state: AllReducers) => state.wallpaper);

  const userName = useSelector(
    (state: AllReducers) => state.setting.person.name,
  );

  switch (e.type) {
    case SettingMenuType.SysTop:
      return (
        <div key={i} className={e.type}>
          <div className="left">
            <img
              src={`img/wallpaper/${wall.src}`}
              alt=""
              className="device_img"
            />
            <div className="column_device">
              <p className="device_name">Liber-V</p>
              <p className="device_model">NS14A8</p>
              <p className="device_rename">重命名</p>
            </div>
          </div>
          <div className="right">
            <div className="column" onClick={() => onSetPage('Windows Update')}>
              <img
                src="img/settings/Windows Update.webp"
                alt=""
                height={20}
                width={20}
              />
              <p>
                系统 更新
                <br />
                <span className="column_lower">上次检查时间 1小时前</span>
              </p>
            </div>
          </div>
        </div>
      );
    case SettingMenuType.NetTop:
      return (
        <div key={i} className="netTop">
          <div>
            <img src="img/settings/wifi.png" alt="" height={100} width={100} />
            <div>
              <h2 className="font-medium text-lg">WiFi</h2>
              <p>已连接, 安全</p>
            </div>
          </div>
          <div className="box">
            <span className="settingsIcon"></span>
            <div>
              <h3>属性</h3>
              <p>公用网络 5 Ghz</p>
            </div>
          </div>
          <div className="box">
            <span className="settingsIcon"></span>
            <div>
              <h3>数据使用量</h3>
              <p>{Math.round(Math.random() * 100)}GB, 过去 30 天</p>
            </div>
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
    case SettingMenuType.AccountsTop:
      return (
        <div key={i} className="accountsTop ">
          <img src="img/settings/defAccount.webp" alt="" width={90} />
          <div>
            <p>{userName.toUpperCase()}</p>
            <p>本地账户</p>
            <p>管理员</p>
          </div>
        </div>
      );
    case SettingMenuType.TimeTop:
      return (
        <div className="timeTop">
          <h1>
            {new Date().toLocaleTimeString('zh-CN', {
              hour: 'numeric',
              minute: 'numeric',
              hour12: true,
            })}
          </h1>
        </div>
      );
    case SettingMenuType.LangSwitcher:
      return (
        <div key={i} className="tile langSwitcherTile">
          <span className="settingsIcon"></span>
          <div className="tile_content">
            <p>系统语言</p>
            <p className="tile_desc">
              系统功能，如设置和文件 资源管理器将以该语言显示
            </p>
          </div>
          <LangSwitch />
        </div>
      );
    case SettingMenuType.UpdateTop:
      return (
        <div key={i} className="updateTop">
          <div className="left">
            <img src="img/settings/update.png" width={90} alt="" />
            <div>
              <h2>你使用的是最新版本</h2>
              <p>
                上次检查时间: 今天&&nbsp;
                {new Date().toLocaleTimeString('zh-CN', {
                  hour: 'numeric',
                  minute: 'numeric',
                  hour12: true,
                })}
              </p>
            </div>
          </div>
          <div className="right">
            <div
              className="btn"
              onClick={() => {
                onSetUpdating(true);
                setTimeout(() => {
                  onSetUpdating(false);
                  onSetupModalOpen(true);
                }, Math.random() * 2000);
              }}
            >
              {updating ? '检查更新中...' : '检查更新'}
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
