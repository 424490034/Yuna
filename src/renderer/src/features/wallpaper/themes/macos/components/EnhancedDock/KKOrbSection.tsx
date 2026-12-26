import { motion } from 'framer-motion';
import React from 'react';
import styled from 'styled-components';
import { KKOrb } from '../../../../components/kk';
import { MacContextMenuKeys } from '../../consts/contextMenu';
import { DockPosition, IconSize } from '../../consts/dock';
import { DockSeparator } from './DockSeparator';
import { DOCK_ORB_BASE_SIZE } from './consts';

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
  // info 自适应缩放比例，1 = 基准尺寸
  fitScale?: number;
};

// info KK流体球区域组件（含分隔符）
export const KKOrbSection: React.FC<KKOrbSectionProps> = ({
  enabled,
  fixedPosition,
  position,
  setPosition,
  iconSize,
  dockPosition,
  fitScale = 1,
}) => {
  if (!enabled) return null;

  // info 流体球基准尺寸
  const orbBaseSize = DOCK_ORB_BASE_SIZE[iconSize];
  // info 流体球自适应后的占位尺寸
  const orbScaledSize = orbBaseSize * fitScale;

  return (
    <>
      <DockSeparator
        visible={!fixedPosition}
        dockPosition={dockPosition}
        fitScale={fitScale}
      />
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
        data-menu={MacContextMenuKeys.KKOrb}
      >
        {fixedPosition ? (
          <KKOrb
            iconSize={iconSize}
            showStatus={false}
            enableFixedPosition={true}
            position={position}
            setPosition={setPosition}
            contextMenuKey={MacContextMenuKeys.KKOrb}
          />
        ) : (
          <OrbFitBox $size={orbScaledSize}>
            <OrbScaleBox $size={orbBaseSize} $scale={fitScale}>
              <KKOrb
                iconSize={iconSize}
                showStatus={false}
                enableFixedPosition={false}
                position={position}
                setPosition={setPosition}
                contextMenuKey={MacContextMenuKeys.KKOrb}
              />
            </OrbScaleBox>
          </OrbFitBox>
        )}
      </motion.div>
    </>
  );
};

// info 流体球自适应占位容器
const OrbFitBox = styled.div<{ $size: number }>`
  width: ${({ $size }) => $size}px;
  height: ${({ $size }) => $size}px;
  flex-shrink: 0;
  overflow: visible;
`;

// info 流体球按基准尺寸渲染后整体缩放
const OrbScaleBox = styled.div<{ $size: number; $scale: number }>`
  width: ${({ $size }) => $size}px;
  height: ${({ $size }) => $size}px;
  transform: scale(${({ $scale }) => $scale});
  transform-origin: top left;
`;
