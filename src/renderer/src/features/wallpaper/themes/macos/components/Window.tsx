import { motion } from 'framer-motion';
import { useDesktop } from '../providers';
import { IconPack } from '../../../../../components/Icon';
import { Close, Minus, FullScreen } from '@icon-park/react';
import React from 'react';

interface WindowProps {
  appId: string;
  children?: React.ReactNode;
}

export const Window = ({ appId, children }: WindowProps) => {
  const { apps, closeApp, minimizeApp } = useDesktop();
  const app = apps.find((a) => a.id === appId);

  if (!app || !app.isRunning || app.isMinimized) return null;

  const handleClose = () => {
    closeApp(appId);
  };

  const handleMinimize = () => {
    minimizeApp(appId);
  };

  const handleMaximize = () => {
    // TODO: 实现最大化功能
  };

  return (
    <motion.div
      initial={{ scale: 0.8, opacity: 0, y: 50 }}
      animate={{ scale: 1, opacity: 1, y: 0 }}
      exit={{ scale: 0.8, opacity: 0, y: 50 }}
      transition={{
        duration: 0.3,
        ease: 'easeInOut',
        delay: 0.1,
      }}
      className="fixed inset-4 bg-white/90 backdrop-blur-xl rounded-2xl shadow-2xl border border-white/30 overflow-hidden"
      style={{
        left: app.windowPosition?.x || 100,
        top: app.windowPosition?.y || 100,
        width: 'calc(100vw - 200px)',
        height: 'calc(100vh - 200px)',
      }}
    >
      {/* 窗口标题栏 */}
      <div className="flex items-center justify-between px-4 py-3 bg-white/50 border-b border-white/30">
        <div className="flex items-center space-x-2">
          <span className="text-sm font-medium text-macos-gray-700">
            {app.name}
          </span>
        </div>

        {/* 窗口控制按钮 */}
        <div className="flex items-center space-x-2">
          <motion.button
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.9 }}
            onClick={handleClose}
            className="w-3 h-3 rounded-full bg-macos-red hover:bg-red-500 transition-colors"
          >
            <IconPack Comp={Close} size={8} />
          </motion.button>

          <motion.button
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.9 }}
            onClick={handleMinimize}
            className="w-3 h-3 rounded-full bg-macos-yellow hover:bg-yellow-500 transition-colors"
          >
            <IconPack Comp={Minus} size={8} />
          </motion.button>

          <motion.button
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.9 }}
            onClick={handleMaximize}
            className="w-3 h-3 rounded-full bg-macos-green hover:bg-green-500 transition-colors"
          >
            <IconPack Comp={FullScreen} size={8} />
          </motion.button>
        </div>
      </div>

      {/* 窗口内容区域 */}
      <div className="flex-1 p-6 overflow-auto">
        {children || (
          <div className="flex items-center justify-center h-full text-macos-gray-500">
            <div className="text-center">
              <div className="text-6xl mb-4">{app.icon}</div>
              <h2 className="text-2xl font-semibold mb-2">{app.name}</h2>
              <p className="text-macos-gray-400">应用内容区域</p>
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
};
