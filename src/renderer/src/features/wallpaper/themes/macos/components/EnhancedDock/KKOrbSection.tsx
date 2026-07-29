import { motion } from 'framer-motion';
import React from 'react';
import { KKOrb } from '../../../../components/kk';
import { MacContextMenuKeys } from '../../consts/contextMenu';
import { DockPosition, IconSize } from '../../consts/dock';
import { DockSeparator } from './DockSeparator';

type KKOrbSectionProps = {
  // info KK流体球开关
  enabled: boolean;
  // info 是否启用固定位置
  fixedPosition: boolean;
  // info 固定位置坐标
  position: { x: number; y: number };
  // info 设置固定位置
  setPosition: (pos: { x: number; y: number }) => void;
  // info 图标尺寸
  iconSize: IconSize;
  // info Dock停靠位置
  dockPosition: DockPosition;
};

// info KK流体球区域组件（含分隔符）
export const KKOrbSection: React.FC<KKOrbSectionProps> = ({
  enabled,
  fixedPosition,
  position,
  setPosition,
  iconSize,
  dockPosition,
}) => {
  if (!enabled) return null;

  return (
    <>
      <DockSeparator visible={!fixedPosition} dockPosition={dockPosition} />
      <motion.div
        key="kkorb"
        layout
        initial={{ width: 0, opacity: 0, scale: 0 }}
        animate={{ width: 'auto', opacity: 1, scale: 1 }}
        exit={{ width: 0, opacity: 0, scale: 0 }}
        transition={{
          type: 'spring' as const,
          bounce: 0.3,
          duration: 0.5,
        }}
        className="flex items-end"
        data-menu={MacContextMenuKeys.KKOrb}
      >
        <KKOrb
          iconSize={iconSize}
          showStatus={false}
          enableFixedPosition={fixedPosition}
          position={position}
          setPosition={setPosition}
          contextMenuKey={MacContextMenuKeys.KKOrb}
        />
      </motion.div>
    </>
  );
};
