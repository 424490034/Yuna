import React from 'react';
import { Drawer } from '../../../../../components/Drawer';
import { ControlConfig } from './ControlConfig';

type ControlDrawerProps = {
  open: boolean;
  onClose: () => void;
};

export const ControlDrawer = ({ open, onClose }: ControlDrawerProps) => {
  return (
    <Drawer
      title="项目全局化配置"
      open={open}
      onClose={onClose}
      size={450}
      destroyOnHidden
    >
      <ControlConfig />
    </Drawer>
  );
};
