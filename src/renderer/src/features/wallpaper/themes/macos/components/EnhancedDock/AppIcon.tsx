import { motion, AnimatePresence } from 'framer-motion';
import { Icon } from '../../../../../../components/General';
import { DockItem, DockRunningState, IconSize } from '../../consts/dock';
import { useMemo, useState } from 'react';
import styled from 'styled-components';
import { DOCK_ICON_IMAGE_WIDTH, DOCK_ICON_SIZE_CLASSES } from './consts';

/* info WacOS 运行指示点（dock.rs:2424-2459，Tahoe）：
   r = max(tile×0.028, 1.25)，圆心距底板底 tile×0.088；
   minimized 短横半宽 tile×0.16、高 dr×0.8；
   颜色 暗 白0.85 / 亮 墨0.85 */
const INDICATOR_TILE = 64; // medium 容器宽
const indicatorR = Math.max(INDICATOR_TILE * 0.028, 1.25);

// info 运行状态指示器样式配置（WacOS 度量）
const INDICATOR_CONFIG: Record<
  DockRunningState,
  { width: number; height: number; opacity: number; radius: string }
> = {
  [DockRunningState.NotRunning]: {
    width: 0,
    height: 0,
    opacity: 0,
    radius: '0',
  },
  [DockRunningState.Running]: {
    width: indicatorR * 2,
    height: indicatorR * 2,
    opacity: 0.85,
    radius: '50%',
  },
  [DockRunningState.Minimized]: {
    width: INDICATOR_TILE * 0.16 * 2,
    height: Math.max(indicatorR * 0.8, 2),
    opacity: 0.85,
    radius: `${Math.max(indicatorR * 0.8, 2) / 2}px`,
  },
  [DockRunningState.Focused]: {
    width: indicatorR * 2,
    height: indicatorR * 2,
    opacity: 1.0,
    radius: '50%',
  },
};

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
};

export const AppIcon = ({
  app,
  size = IconSize.Medium,
  runningState = DockRunningState.NotRunning,
  pressed = false,
  magnifyScale = 1,
}: AppIconProps) => {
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

  // info 指示器样式（WacOS：Tahoe 暗 白0.85 / 亮 墨0.85，全部统一色）
  const indicatorStyle = useMemo(() => {
    if (runningState === DockRunningState.NotRunning) return null;
    const config = INDICATOR_CONFIG[runningState];
    return {
      width: config.width,
      height: config.height,
      borderRadius: config.radius,
      backgroundColor: 'var(--wacos-dock-indicator)',
      opacity: config.opacity,
    };
  }, [runningState]);

  return (
    <IconContainer
      className={`${DOCK_ICON_SIZE_CLASSES[size]} relative group transition-all duration-300 ease-in-out`}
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
      <IconWrapper className="absolute inset-0 bg-gradient-to-br rounded-2xl shadow-lg">
        <Icon
          className="dskIcon prtclk"
          src={app.icon}
          pr
          width={DOCK_ICON_IMAGE_WIDTH[size]}
          menu="app"
          ext={isExternalIcon ? true : undefined}
        />
      </IconWrapper>

      {/* info 悬停光效 */}
      <HoverOverlay className="absolute inset-0 bg-gradient-to-br from-white/30 to-transparent rounded-2xl" />

      {/* info WacOS 按压黑罩：黑 α0.35、圆角 art×0.22，即时切换无动画（dock.rs:2417-2420） */}
      <PressOverlay $pressed={pressed} className="absolute inset-0 rounded-2xl" />

      {/* info 运行状态指示器 */}
      <AnimatePresence>
        {indicatorStyle && (
          <motion.div
            key="dock-indicator"
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            transition={{
              type: 'spring' as const,
              stiffness: 500,
              damping: 30,
              mass: 0.5,
            }}
            style={{
              position: 'absolute',
              bottom: -4,
              left: '50%',
              transform: 'translateX(-50%)',
              ...indicatorStyle,
            }}
          />
        )}
      </AnimatePresence>
    </IconContainer>
  );
};

// info 图标容器
const IconContainer = styled.div`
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
const IconWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
`;

// info 悬停光效遮罩
const HoverOverlay = styled.div`
  opacity: 0;
  transition: opacity 0.3s;
  pointer-events: none;

  .group:hover & {
    opacity: 1;
  }
`;

// info WacOS 按压黑罩：即时切换（无过渡），drop 目标 α0.25（dock.rs:2417-2420）
const PressOverlay = styled.div<{ $pressed: boolean }>`
  background: rgba(0, 0, 0, 0.35);
  opacity: ${({ $pressed }) => ($pressed ? 1 : 0)};
  transition: none;
  pointer-events: none;
`;
