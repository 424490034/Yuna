/* eslint-disable @typescript-eslint/no-explicit-any */
import { motion } from 'framer-motion';
import { useDesktop } from '../providers';
import React, { useState } from 'react';
import { IconPack } from '../../../../../components/Icon';
import {
  Close,
  Minus,
  FullScreen,
  HamburgerButton,
  Home,
  Shield,
  Dashboard,
  Box,
  DocDetail,
} from '@icon-park/react';
import { Icon } from '../../../../../components/General';
import { MacContextMenuKeys } from '../consts/contextMenu';

interface EnhancedWindowProps {
  appId: string;
  children?: React.ReactNode;
}

const sidebarItems = {
  finder: [
    { icon: Home, label: '最近使用', active: true },
    { icon: DocDetail, label: '文档', active: false },
    { icon: Box, label: '应用程序', active: false },
    { icon: HamburgerButton, label: '桌面', active: false },
  ],
  cleanmymac: [
    { icon: HamburgerButton, label: '智能扫描', active: true },
    {
      section: '清理',
      items: [
        { icon: DocDetail, label: '系统垃圾' },
        { icon: Box, label: '邮件附件' },
        { icon: HamburgerButton, label: '废纸篓' },
      ],
    },
    {
      section: '防护',
      items: [
        { icon: Shield, label: '恶意软件移除' },
        { icon: HamburgerButton, label: '隐私' },
      ],
    },
    {
      section: '加速',
      items: [
        { icon: Dashboard, label: '优化' },
        { icon: HamburgerButton, label: '维护' },
      ],
    },
  ],
};

export const EnhancedWindow = ({ appId, children }: EnhancedWindowProps) => {
  const { apps, closeApp, minimizeApp } = useDesktop();
  const app = apps.find((a) => a.id === appId);
  const [sidebarOpen] = useState(true);

  if (!app || !app.isRunning || app.isMinimized) return null;

  const handleClose = () => closeApp(appId);
  const handleMinimize = () => minimizeApp(appId);

  const currentSidebarItems =
    sidebarItems[appId as keyof typeof sidebarItems] || sidebarItems.finder;

  return (
    <motion.div
      initial={{ scale: 0.7, opacity: 0, y: 100 }}
      animate={{ scale: 1, opacity: 1, y: 0 }}
      exit={{ scale: 0.7, opacity: 0, y: 100 }}
      transition={{
        duration: 0.4,
        ease: [0.32, 0.72, 0, 1] as const,
      }}
      className="fixed inset-8 rounded-2xl shadow-2xl overflow-hidden"
      style={{
        backgroundColor: 'var(--theme-bg-secondary)',
        border: '1px solid var(--theme-border-primary)',
        color: 'var(--theme-text-primary)',
        backgroundImage:
          'linear-gradient(to bottom right, var(--theme-bg-primary), var(--theme-bg-secondary))',
        left: app.windowPosition?.x || 80,
        top: app.windowPosition?.y || 80,
        width: 'calc(100vw - 160px)',
        height: 'calc(100vh - 160px)',
      }}
      data-menu={MacContextMenuKeys.Window}
      data-lnk-path={appId}
    >
      {/* 窗口标题栏 */}
      <div
        className="flex items-center justify-between px-6 py-4 backdrop-blur-sm"
        style={{
          backgroundColor: 'var(--theme-bg-primary)',
          borderBottom: '1px solid var(--theme-border-primary)',
        }}
      >
        <div className="flex items-center space-x-3">
          {/* 交通灯按钮 */}
          <div className="flex items-center space-x-2">
            <motion.button
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              onClick={handleClose}
              className="w-3 h-3 rounded-full shadow-sm hover:shadow-md transition-all duration-200 flex items-center justify-center"
              style={{ backgroundColor: 'var(--theme-accent-red)' }}
            >
              <IconPack Comp={Close} size={8} />
            </motion.button>

            <motion.button
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              onClick={handleMinimize}
              className="w-3 h-3 rounded-full shadow-sm hover:shadow-md transition-all duration-200 flex items-center justify-center"
              style={{ backgroundColor: 'var(--theme-accent-yellow)' }}
            >
              <IconPack Comp={Minus} size={8} />
            </motion.button>

            <motion.button
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              className="w-3 h-3 rounded-full shadow-sm hover:shadow-md transition-all duration-200 flex items-center justify-center"
              style={{ backgroundColor: 'var(--theme-accent-green)' }}
            >
              <IconPack Comp={FullScreen} size={8} />
            </motion.button>
          </div>

          <div
            className="font-medium"
            style={{ color: 'var(--theme-text-primary)' }}
          >
            {app.name}
          </div>
        </div>

        {/* 工具栏 */}
        <div className="flex items-center space-x-4">
          <button
            className="transition-colors"
            style={{ color: 'var(--theme-text-secondary)' }}
            onMouseEnter={(e) =>
              (e.currentTarget.style.color = 'var(--theme-text-primary)')
            }
            onMouseLeave={(e) =>
              (e.currentTarget.style.color = 'var(--theme-text-secondary)')
            }
          >
            <IconPack Comp={HamburgerButton} size={16} />
          </button>
        </div>
      </div>

      <div className="flex h-full">
        {/* 侧边栏 */}
        <motion.div
          initial={false}
          animate={{ width: sidebarOpen ? 240 : 0 }}
          transition={{ duration: 0.3, ease: 'easeInOut' }}
          className="overflow-hidden"
          style={{
            backgroundColor: 'var(--theme-bg-tertiary)',
            borderRight: '1px solid var(--theme-border-primary)',
          }}
        >
          <div className="p-4 space-y-2">
            {currentSidebarItems.map((item: any, index: number) => (
              <div key={index}>
                {item.section ? (
                  <div className="mt-4 first:mt-0">
                    <div
                      className="text-xs font-semibold uppercase tracking-wide mb-2 px-3"
                      style={{ color: 'var(--theme-text-secondary)' }}
                    >
                      {item.section}
                    </div>
                    <div className="space-y-1">
                      {item.items.map((subItem: any, subIndex: number) => (
                        <button
                          key={subIndex}
                          className="w-full flex items-center space-x-3 px-3 py-2 rounded-lg transition-all duration-200 group"
                          style={{ color: 'var(--theme-text-primary)' }}
                          onMouseEnter={(e) =>
                            (e.currentTarget.style.backgroundColor =
                              'var(--theme-bg-primary)')
                          }
                          onMouseLeave={(e) =>
                            (e.currentTarget.style.backgroundColor =
                              'transparent')
                          }
                        >
                          <IconPack
                            Comp={subItem.icon}
                            size={16}
                            className="w-4 h-4"
                          />
                          <span className="text-sm font-medium">
                            {subItem.label}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <button
                    className={`w-full flex items-center space-x-3 px-3 py-2 rounded-lg transition-all duration-200 ${
                      item.active ? 'shadow-sm' : ''
                    }`}
                    style={{
                      backgroundColor: item.active
                        ? 'var(--theme-accent)'
                        : 'transparent',
                      color: item.active
                        ? 'white'
                        : 'var(--theme-text-primary)',
                    }}
                    onMouseEnter={(e) => {
                      if (!item.active)
                        e.currentTarget.style.backgroundColor =
                          'var(--theme-bg-primary)';
                    }}
                    onMouseLeave={(e) => {
                      if (!item.active)
                        e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <IconPack
                      Comp={item.icon}
                      size={16}
                      className="w-4 h-4"
                      color={item.active ? 'white' : undefined}
                    />
                    <span className="text-sm font-medium">{item.label}</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        </motion.div>

        {/* 主内容区域 */}
        <div className="flex-1 p-8 overflow-auto">
          {children || (
            <div className="h-full flex items-center justify-center">
              <div className="text-center max-w-md">
                {/* 主图标 */}
                <div className="w-32 h-32 mx-auto mb-6 rounded-3xl shadow-2xl flex items-center justify-center">
                  <Icon
                    className="dskIcon prtclk"
                    src={app.icon}
                    pr
                    width={128}
                    menu="app"
                  />
                </div>

                {/* 标题 */}
                <h1
                  className="text-3xl font-bold mb-3"
                  style={{ color: 'var(--theme-text-primary)' }}
                >
                  欢迎使用 {app.name}
                </h1>

                {/* 副标题 */}
                <p
                  className="text-lg mb-8"
                  style={{ color: 'var(--theme-text-secondary)' }}
                >
                  从一次全面扫描开始。
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
};
