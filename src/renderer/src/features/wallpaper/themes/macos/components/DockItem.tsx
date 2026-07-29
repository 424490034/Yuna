import { motion } from 'framer-motion';
import React, { useState } from 'react';
import { useDesktop } from '../providers';
import { clsx } from 'clsx';

interface DockItemProps {
  item: {
    id: string;
    app: {
      id: string;
      name: string;
      icon: string;
      isRunning: boolean;
    };
  };
  isHovered: boolean;
  hoveredIndex: number;
  currentIndex: number;
}

export const DockItem = ({
  item,
  isHovered,
  hoveredIndex,
  currentIndex,
}: DockItemProps) => {
  const { launchApp, activeApp } = useDesktop();
  const [isClicked, setIsClicked] = useState(false);

  // 计算涟漪效果
  const distance = Math.abs(currentIndex - hoveredIndex);
  const scale = isHovered ? 1.3 : distance === 1 ? 1.1 : 1;
  const yOffset = isHovered ? -10 : distance === 1 ? -5 : 0;

  const handleClick = () => {
    setIsClicked(true);
    launchApp(item.app.id);

    // 重置点击状态
    setTimeout(() => setIsClicked(false), 600);
  };

  const bounceAnimation = {
    y: isClicked ? [0, -20, 0] : [0, yOffset],
    scale: isClicked ? [1, 1.1, 1] : scale,
    transition: {
      duration: isClicked ? 0.6 : 0.2,
      times: isClicked ? [0, 0.5, 1] : undefined,
      ease: isClicked ? 'easeOut' as const : 'easeOut' as const,
    },
  };

  return (
    <motion.div
      className={clsx(
        'relative cursor-pointer select-none',
        'mx-1 my-1', // 图标间距
      )}
      whileHover={{ scale: 1.05 }}
      whileTap={{ scale: 0.95 }}
      animate={bounceAnimation}
      onDoubleClick={handleClick}
    >
      {/* 应用图标 */}
      <div className="relative">
        {/* 运行指示器 */}
        {item.app.isRunning && (
          <motion.div
            className="absolute -bottom-1 left-1/2 transform -translate-x-1/2 w-1 h-1 bg-macos-gray-600 rounded-full"
            initial={{ opacity: 0, scale: 0 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.2 }}
          />
        )}

        {/* 图标容器 */}
        <div
          className={clsx(
            'w-12 h-12 rounded-xl flex items-center justify-center text-2xl',
            'bg-gradient-to-br from-white/80 to-white/60',
            'shadow-lg border border-white/40',
            'transition-all duration-200',
            {
              'ring-2 ring-macos-blue/50': activeApp === item.app.id,
              'shadow-xl': isHovered,
            },
          )}
        >
          {item.app.icon}
        </div>
      </div>

      {/* 悬停提示 */}
      <motion.div
        className="absolute -top-12 left-1/2 transform -translate-x-1/2 bg-macos-gray-800 text-white text-xs px-2 py-1 rounded-md whitespace-nowrap opacity-0 pointer-events-none"
        initial={{ opacity: 0, y: 10 }}
        animate={{
          opacity: isHovered ? 1 : 0,
          y: isHovered ? 0 : 10,
        }}
        transition={{ duration: 0.2 }}
      >
        {item.app.name}
      </motion.div>
    </motion.div>
  );
};
