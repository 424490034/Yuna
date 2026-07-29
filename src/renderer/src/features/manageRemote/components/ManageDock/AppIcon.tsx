import { motion, AnimatePresence } from 'framer-motion';
import { ManageIcon } from './ManageIcon';
import { DockItem, DockRunningState, IconSize } from '../../consts/dock';
import { useMemo } from 'react';
import styled from 'styled-components';
import { DOCK_ICON_IMAGE_WIDTH, DOCK_ICON_SIZE_CLASSES } from './consts';

// info 运行状态指示器样式配置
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
    width: 4,
    height: 4,
    opacity: 0.6,
    radius: '50%',
  },
  [DockRunningState.Minimized]: {
    width: 6,
    height: 2,
    opacity: 0.7,
    radius: '1px',
  },
  [DockRunningState.Focused]: {
    width: 12,
    height: 3,
    opacity: 1.0,
    radius: '1.5px',
  },
};

// info 应用图标组件属性
type AppIconProps = {
  // info 应用数据
  app: DockItem['app'];
  // info 图标尺寸
  size?: IconSize;
  // info 运行状态
  runningState?: DockRunningState;
};

// info 应用图标组件
export const AppIcon = ({
  app,
  size = IconSize.Medium,
  runningState = DockRunningState.NotRunning,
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

  // info 指示器样式
  const indicatorStyle = useMemo(() => {
    if (runningState === DockRunningState.NotRunning) return null;
    const config = INDICATOR_CONFIG[runningState];
    const isFocused = runningState === DockRunningState.Focused;

    return {
      width: config.width,
      height: config.height,
      borderRadius: config.radius,
      backgroundColor: isFocused
        ? 'var(--theme-accent)'
        : 'var(--theme-text-primary)',
      opacity: config.opacity,
    };
  }, [runningState]);

  return (
    <IconContainer
      className={`${DOCK_ICON_SIZE_CLASSES[size]} relative group transition-all duration-300 ease-in-out`}
      title={app.name}
    >
      {/* info 图标内容 */}
      <IconWrapper className="absolute inset-0 bg-gradient-to-br rounded-2xl shadow-lg">
        <ManageIcon
          className="dskIcon prtclk"
          src={app.icon}
          width={DOCK_ICON_IMAGE_WIDTH[size]}
          menu="app"
          ext={isExternalIcon ? true : undefined}
        />
      </IconWrapper>

      {/* info 悬停光效 */}
      <HoverOverlay className="absolute inset-0 bg-gradient-to-br from-white/30 to-transparent rounded-2xl" />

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
