import { motion, AnimatePresence } from 'framer-motion';
import { Icon } from '../../../../../../components/General';
import { DockItem, DockRunningState, IconSize } from '../../consts/dock';
import { useMemo, useState } from 'react';
import styled from 'styled-components';
import {
  DOCK_ICON_BASE_RADIUS,
  DOCK_ICON_CONTAINER_WIDTH,
  DOCK_ICON_IMAGE_WIDTH,
} from './consts';

type AppIconProps = {
  // info 应用数据
  app: DockItem['app'];
  // info 图标尺寸
  size?: IconSize;
  // info 运行状态
  runningState?: DockRunningState;
  // info WacOS 按压黑罩（dock.rs:2417-2420）：黑 α0.35、圆角 art×0.22，即时切换
  pressed?: boolean;
  // info WacOS 放大系数（父级注入）：标签用它反向缩放保持固定尺寸
  magnifyScale?: number;
  // info 当前自适应图标容器尺寸
  tileSize?: number;
};

export const AppIcon = ({
  app,
  size = IconSize.Medium,
  runningState = DockRunningState.NotRunning,
  pressed = false,
  magnifyScale = 1,
  tileSize,
}: AppIconProps) => {
  // info 基准图标容器尺寸
  const baseTileSize = DOCK_ICON_CONTAINER_WIDTH[size];
  // info 当前图标容器尺寸，未传入时使用基准尺寸
  const currentTileSize = tileSize ?? baseTileSize;
  // info 当前自适应缩放比例
  const fitScale = currentTileSize / baseTileSize;
  // info 当前图标圆角
  const iconRadius = DOCK_ICON_BASE_RADIUS * fitScale;
  // info 当前图标图片宽度
  const iconImageWidth = DOCK_ICON_IMAGE_WIDTH[size] * fitScale;

  // info 判断是否为外部图标
  const isExternalIcon = useMemo(() => {
    return (
      app.icon &&
      (app.icon.startsWith('data:') ||
        app.icon.includes(':\\') ||
        app.icon.startsWith('http'))
    );
  }, [app.icon]);

  // info WacOS 标签：reveal>0.9 时立即显示、无淡入（dock.rs:2005-2037）
  const [hovered, setHovered] = useState(false);

  // info 运行状态指示器尺寸与透明度
  const indicatorMetrics = useMemo(() => {
    if (runningState === DockRunningState.NotRunning) return null;
    // info 常规圆点半径
    const dotRadius = Math.max(currentTileSize * 0.028, 1.25);
    // info 最小化短横高度
    const dashHeight = Math.max(dotRadius * 0.8, 2);

    if (runningState === DockRunningState.Minimized) {
      return {
        width: currentTileSize * 0.32,
        height: dashHeight,
        radius: `${dashHeight / 2}px`,
        opacity: 0.85,
      };
    }

    return {
      width: dotRadius * 2,
      height: dotRadius * 2,
      radius: '50%',
      opacity: runningState === DockRunningState.Focused ? 1 : 0.85,
    };
  }, [currentTileSize, runningState]);

  return (
    <IconContainer
      className="relative group"
      $tileSize={currentTileSize}
      $radius={iconRadius}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* info WacOS Dock 标签：高 26、宽 textW+22、圆角 6、距图标 14、下指针 7（dock.rs:2005-2038）
          标签为固定尺寸：以 scale(1/放大) 反向抵消父级图标放大，间距同步反缩放保持 14px 视觉距离 */}
      {hovered && (
        <DockLabelWrap
          aria-hidden
          style={{
            bottom: `calc(100% + ${14 / magnifyScale}px)`,
            transform: `translateX(-50%) scale(${1 / magnifyScale})`,
            transformOrigin: 'bottom center',
          }}
        >
          <DockLabel>{app.name}</DockLabel>
          <DockLabelPointer />
        </DockLabelWrap>
      )}
      <IconWrapper
        className="absolute inset-0 bg-gradient-to-br shadow-lg"
        $radius={iconRadius}
      >
        <Icon
          className="dskIcon prtclk"
          src={app.icon}
          pr
          width={iconImageWidth}
          menu="app"
          ext={isExternalIcon ? true : undefined}
        />
      </IconWrapper>

      {/* info 悬停光效 */}
      <HoverOverlay
        className="absolute inset-0 bg-gradient-to-br from-white/30 to-transparent"
        $radius={iconRadius}
      />

      {/* info WacOS 按压黑罩：黑 α0.35、圆角 art×0.22，即时切换无动画（dock.rs:2417-2420） */}
      <PressOverlay
        $pressed={pressed}
        $radius={iconRadius}
        className="absolute inset-0"
      />

      {/* info 运行状态指示器 */}
      <AnimatePresence>
        {indicatorMetrics && (
          <RunningIndicator
            key="dock-indicator"
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: indicatorMetrics.opacity }}
            exit={{ scale: 0, opacity: 0 }}
            transition={{
              type: 'spring' as const,
              stiffness: 500,
              damping: 30,
              mass: 0.5,
            }}
            $width={indicatorMetrics.width}
            $height={indicatorMetrics.height}
            $radius={indicatorMetrics.radius}
            $bottom={currentTileSize * 0.0625}
          />
        )}
      </AnimatePresence>
    </IconContainer>
  );
};

// info 图标容器
const IconContainer = styled.div<{ $tileSize: number; $radius: number }>`
  position: relative;
  width: ${({ $tileSize }) => $tileSize}px;
  height: ${({ $tileSize }) => $tileSize}px;
  border-radius: ${({ $radius }) => $radius}px;
  transition: all 0.3s ease-in-out;
`;

/* info WacOS Dock 标签：填充 暗(0.17,0.17,0.18,.92) / 亮(0.94,0.94,0.95,.95)，
   描边 0.8px 白.14/黑.10，文字 13pt 白.92/黑.85（dock.rs:2005-2038,3820） */
const DockLabelWrap = styled.div`
  position: absolute;
  bottom: calc(100% + 14px);
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  z-index: 60;
  pointer-events: none;
`;

const DockLabel = styled.div`
  box-sizing: border-box;
  height: 26px;
  padding: 0 11px;
  max-width: 250px;
  display: inline-flex;
  align-items: center;
  border-radius: 6px;
  font-size: 13px;
  line-height: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--wacos-tooltip-fg);
  background: var(--wacos-tooltip-bg);
  border: 0.8px solid var(--wacos-rim-outer);
  box-shadow: var(--wacos-shadow-tooltip);
`;

const DockLabelPointer = styled.div`
  width: 0;
  height: 0;
  border-left: 7px solid transparent;
  border-right: 7px solid transparent;
  border-top: 7px solid var(--wacos-tooltip-bg);
  margin-top: -1px;
`;

// info 图标内容包裹
const IconWrapper = styled.div<{ $radius: number }>`
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: ${({ $radius }) => $radius}px;
`;

// info 悬停光效遮罩
const HoverOverlay = styled.div<{ $radius: number }>`
  opacity: 0;
  transition: opacity 0.3s;
  pointer-events: none;
  border-radius: ${({ $radius }) => $radius}px;

  .group:hover & {
    opacity: 1;
  }
`;

// info WacOS 按压黑罩：即时切换（无过渡），drop 目标 α0.25（dock.rs:2417-2420）
const PressOverlay = styled.div<{ $pressed: boolean; $radius: number }>`
  background: rgba(0, 0, 0, 0.35);
  border-radius: ${({ $radius }) => $radius}px;
  opacity: ${({ $pressed }) => ($pressed ? 1 : 0)};
  transition: none;
  pointer-events: none;
`;

// info 运行状态指示器
const RunningIndicator = styled(motion.div)<{
  $width: number;
  $height: number;
  $radius: string;
  $bottom: number;
}>`
  position: absolute;
  bottom: -${({ $bottom }) => $bottom}px;
  left: 50%;
  margin-left: ${({ $width }) => -$width / 2}px;
  width: ${({ $width }) => $width}px;
  height: ${({ $height }) => $height}px;
  border-radius: ${({ $radius }) => $radius};
  background-color: var(--wacos-dock-indicator);
`;
