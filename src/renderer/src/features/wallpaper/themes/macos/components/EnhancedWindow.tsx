/* eslint-disable @typescript-eslint/no-explicit-any */
import { motion } from 'framer-motion';
import { useDesktop } from '../providers';
import React, { useState } from 'react';
import { IconPack } from '../../../../../components/Icon';
import {
  HamburgerButton,
  Home,
  Shield,
  Dashboard,
  Box,
  DocDetail,
} from '@icon-park/react';
import { Icon } from '../../../../../components/General';
import { MacContextMenuKeys } from '../consts/contextMenu';
import { TrafficLights } from '../wacos/TrafficLights';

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
      initial={{ scale: 0.985, opacity: 0, y: 24 }}
      animate={{ scale: 1, opacity: 1, y: 0 }}
      exit={{ scale: 0.985, opacity: 0, y: 24 }}
      transition={{
        duration: 0.17,
        opacity: { duration: 0.085 },
        scale: { type: 'spring' as const, stiffness: 987, damping: 34 },
      }}
      className="fixed overflow-hidden shadow-2xl"
      style={{
        backgroundColor: 'var(--wacos-window-bg)',
        color: 'var(--wacos-text-primary)',
        borderRadius: 'var(--wacos-window-radius)',
        border: '1px solid var(--wacos-window-rim)',
        boxShadow: 'var(--wacos-shadow-window)',
        left: app.windowPosition?.x || 80,
        top: app.windowPosition?.y || 80,
        width: 'calc(100vw - 160px)',
        height: 'calc(100vh - 160px)',
      }}
      data-menu={MacContextMenuKeys.Window}
      data-lnk-path={appId}
    >
      {/* 窗口标题栏（Tahoe 统一工具栏 52pt） */}
      <div
        className="flex items-center justify-between px-4"
        style={{
          height: 52,
          backgroundColor: 'var(--wacos-window-glass)',
          borderBottom: '1px solid var(--wacos-separator)',
        }}
      >
        <div className="flex items-center" style={{ gap: 10 }}>
          {/* 交通灯：WacOS Tahoe first 16 / pitch 23 / r 7，组悬停显字形，无缩放动画 */}
          <TrafficLights onClose={handleClose} onMinimize={handleMinimize} />
          <div
            style={{
              fontSize: 13,
              fontWeight: 600,
              color: 'var(--wacos-text-primary)',
            }}
          >
            {app.name}
          </div>
        </div>

        {/* 工具栏 */}
        <div className="flex items-center" style={{ gap: 16 }}>
          <button
            className="transition-colors"
            style={{ color: 'var(--wacos-text-secondary)' }}
            onMouseEnter={(e) =>
              (e.currentTarget.style.color = 'var(--wacos-text-primary)')
            }
            onMouseLeave={(e) =>
              (e.currentTarget.style.color = 'var(--wacos-text-secondary)')
            }
          >
            <IconPack Comp={HamburgerButton} size={16} />
          </button>
        </div>
      </div>

      <div className="flex h-full" style={{ height: 'calc(100% - 52px)' }}>
        {/* 侧边栏（Tahoe 侧栏玻璃） */}
        <motion.div
          initial={false}
          animate={{ width: sidebarOpen ? 247 : 0 }}
          transition={{ duration: 0.3, ease: 'easeInOut' }}
          className="overflow-hidden"
          style={{
            backgroundColor: 'var(--wacos-window-sidebar)',
            borderRight: '1px solid var(--wacos-separator)',
          }}
        >
          <div className="p-3 space-y-1">
            {currentSidebarItems.map((item: any, index: number) => (
              <div key={index}>
                {item.section ? (
                  <div className="mt-4 first:mt-0">
                    <div
                      className="text-xs font-semibold uppercase tracking-wide mb-2 px-3"
                      style={{ color: 'var(--wacos-text-tertiary)' }}
                    >
                      {item.section}
                    </div>
                    <div className="space-y-1">
                      {item.items.map((subItem: any, subIndex: number) => (
                        <button
                          key={subIndex}
                          className="w-full flex items-center gap-2 px-3 rounded-lg transition-all duration-200 group"
                          style={{
                            height: 32,
                            color: 'var(--wacos-text-primary)',
                          }}
                          onMouseEnter={(e) =>
                            (e.currentTarget.style.backgroundColor =
                              'var(--theme-component-hover)')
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
                          <span
                            className="font-medium"
                            style={{ fontSize: 13 }}
                          >
                            {subItem.label}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <button
                    className="w-full flex items-center gap-2 px-3 rounded-lg transition-all duration-200"
                    style={{
                      height: 32,
                      backgroundColor: item.active
                        ? 'var(--wacos-accent)'
                        : 'transparent',
                      color: item.active ? 'white' : 'var(--wacos-text-primary)',
                    }}
                    onMouseEnter={(e) => {
                      if (!item.active)
                        e.currentTarget.style.backgroundColor =
                          'var(--theme-component-hover)';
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
                    <span className="font-medium" style={{ fontSize: 13 }}>
                      {item.label}
                    </span>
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
                <div
                  className="mx-auto mb-6 shadow-2xl flex items-center justify-center"
                  style={{
                    width: 128,
                    height: 128,
                    borderRadius: '22.5%',
                  }}
                >
                  <Icon
                    className="dskIcon prtclk"
                    src={app.icon}
                    pr
                    width={112}
                    menu="app"
                  />
                </div>

                {/* 标题 */}
                <h1
                  className="font-bold mb-3"
                  style={{
                    fontSize: 15,
                    color: 'var(--wacos-text-primary)',
                  }}
                >
                  欢迎使用 {app.name}
                </h1>

                {/* 副标题 */}
                <p
                  className="mb-8"
                  style={{
                    fontSize: 13,
                    color: 'var(--wacos-text-secondary)',
                  }}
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
