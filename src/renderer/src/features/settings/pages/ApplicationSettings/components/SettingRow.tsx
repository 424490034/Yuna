import React, { ReactNode } from 'react';
import { Icon } from '@icon-park/react/lib/runtime';
import { IconPack } from '../../../../../components/Icon';
import { SettingRow as Row } from '../styles';

/** 设置行属性 */
interface SettingRowProps {
  /** 行图标 */
  icon: Icon;
  /** 行标题 */
  label: string;
  /** 行说明 */
  desc: string;
  /** 右侧控件 */
  children: ReactNode;
}

/** 通用设置行 */
export const SettingRow = ({
  icon,
  label,
  desc,
  children,
}: SettingRowProps) => (
  <Row className="tile">
    <span className="settingsIcon">
      <IconPack Comp={icon} size={20} />
    </span>
    <div className="app_settings_row_content">
      <p>{label}</p>
      <p className="tile_desc">{desc}</p>
    </div>
    <div className="app_settings_row_extra">{children}</div>
  </Row>
);

export default SettingRow;
