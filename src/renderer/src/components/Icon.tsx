import { IIconProps } from '@icon-park/react/lib/runtime';
import React, { CSSProperties, MouseEventHandler } from 'react';

type IconPackProps = {
  color?: string;
  size?: number | string;
  theme?: 'outline' | 'filled';
  Comp: React.FunctionComponent<IIconProps>;
  onClick?: MouseEventHandler | undefined;
  style?: CSSProperties;
  className?: string;
  title?: string;
};

export const IconPack = ({
  color,
  size = 16,
  Comp,
  theme = 'outline',
  onClick,
  style,
  className = '',
  title,
}: IconPackProps) => (
  <Comp
    className={`ant-menu-item-icon ${className}`}
    theme={theme}
    size={size}
    fill={color}
    onClick={onClick}
    style={style}
    title={title}
  />
);
