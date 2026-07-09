import React from 'react';
import { SettingsPagesCompProps } from '..';
import { SettingMenuComp } from '../../layout/Content/SettingMenuComp';

type YuanPlatformShortcutProps = SettingsPagesCompProps;

export const YuanPlatformShortcut = ({ menu }: YuanPlatformShortcutProps) => {
  return (
    <>
      {(menu.childMenu || []).map((item, index) => {
        return <SettingMenuComp key={index} e={item} i={index} />;
      })}
    </>
  );
};
