import { motion, AnimatePresence } from 'framer-motion';
import React, { useCallback, useMemo, useRef } from 'react';
import { useTheme, useManageSettings } from '../../providers';
import type { Theme } from '../../providers';
import { IconPack } from '../../../../components/Icon';
import { SunOne, Moon, Platte as PaletteIcon } from '@icon-park/react';
import { useMenubarPopupMutex } from './hooks/useMenubarPopupMutex';
import { useMenuBarPopupLayout } from './hooks/useMenuBarPopupLayout';

// info 主题选项配置类型
type ThemeOption = {
  name: Theme;
  icon: React.ReactNode;
  label: string;
  color: string;
  desc: string;
};

/**
 * 主题切换组件
 * 通过 manageRemote providers 获取和设置主题，无 electron 依赖
 */
export const ThemeToggle = () => {
  // info 主题上下文
  const { theme, setTheme } = useTheme();
  // info 设置上下文：菜单栏位置
  const { menuBarPosition } = useManageSettings();
  // info 锚点引用
  const anchorRef = useRef<HTMLButtonElement>(null);
  // info 弹出层互斥锁
  const { isOpen, toggle, close } = useMenubarPopupMutex('theme-toggle');
  // info 弹出层布局
  const popupLayout = useMenuBarPopupLayout(menuBarPosition, anchorRef);

  // info 主题选项列表
  const themes = useMemo<ThemeOption[]>(
    () => [
      {
        name: 'light',
        icon: <IconPack Comp={SunOne} size={16} color="white" />,
        label: '浅色',
        color: 'bg-gradient-to-br from-yellow-400 to-orange-400',
        desc: '明亮的浅色界面',
      },
      {
        name: 'dark',
        icon: <IconPack Comp={Moon} size={16} color="white" />,
        label: '深色',
        color: 'bg-gradient-to-br from-gray-700 to-gray-900',
        desc: '优雅的深色界面',
      },
      {
        name: 'blue',
        icon: <IconPack Comp={PaletteIcon} size={16} color="white" />,
        label: '蓝色',
        color: 'bg-gradient-to-br from-blue-400 to-cyan-400',
        desc: '清新的蓝色界面',
      },
    ],
    [],
  );

  // info 当前主题配置
  const currentThemeConfig = useMemo(
    () => themes.find((t) => t.name === theme) ?? themes[0],
    [themes, theme],
  );

  // info 切换主题
  const handleThemeChange = useCallback(
    (newTheme: Theme) => {
      setTheme(newTheme);
      close();
    },
    [setTheme, close],
  );

  // info 切换弹出层
  const handleToggle = useCallback(() => {
    popupLayout.updateAnchorRect();
    toggle();
  }, [popupLayout, toggle]);

  return (
    <div className="relative">
      {/* info 主题切换按钮 */}
      <motion.button
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        ref={anchorRef}
        onClick={handleToggle}
        className="flex items-center space-x-2 px-3 h-8 rounded-lg transition-colors backdrop-blur-sm"
        style={{
          backgroundColor: 'var(--theme-glass-bg)',
          border: '1px solid var(--theme-glass-border)',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.backgroundColor = 'var(--theme-bg-tertiary)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.backgroundColor = 'var(--theme-glass-bg)';
        }}
      >
        <div
          className={`w-5 h-5 rounded-full ${currentThemeConfig.color} flex items-center justify-center`}
          title={`当前主题: ${currentThemeConfig.label}`}
        >
          {currentThemeConfig.icon}
        </div>
      </motion.button>

      <AnimatePresence>
        {isOpen && (
          <>
            {/* info 背景遮罩 */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className={popupLayout.overlayClassName}
              onClick={close}
            />

            {/* info 主题选择弹窗 */}
            <motion.div
              initial={popupLayout.initial}
              animate={popupLayout.animate}
              exit={popupLayout.exit}
              transition={popupLayout.transition}
              className={`${popupLayout.popupClassName} w-64 backdrop-blur-2xl rounded-2xl shadow-2xl border p-4`}
              style={{
                ...popupLayout.popupStyle,
                backgroundColor: 'var(--theme-glass-bg)',
                borderColor: 'var(--theme-glass-border)',
                color: 'var(--theme-text-primary)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3">
                <h3
                  className="font-semibold text-sm"
                  style={{ color: 'var(--theme-text-primary)' }}
                >
                  选择主题
                </h3>
                <p
                  className="text-xs"
                  style={{ color: 'var(--theme-text-secondary)' }}
                >
                  切换不同的视觉风格
                </p>
              </div>

              <div className="space-y-2">
                {themes.map((themeOption) => (
                  <motion.button
                    key={themeOption.name}
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => handleThemeChange(themeOption.name)}
                    className={`w-full flex items-center space-x-3 p-3 rounded-xl transition-all duration-200 ${
                      theme === themeOption.name ? 'ring-2' : ''
                    }`}
                    style={{
                      backgroundColor:
                        theme === themeOption.name
                          ? 'var(--theme-bg-tertiary)'
                          : 'transparent',
                      borderColor:
                        theme === themeOption.name
                          ? 'var(--theme-accent)'
                          : 'transparent',
                    }}
                    onMouseEnter={(e) => {
                      if (theme !== themeOption.name) {
                        e.currentTarget.style.backgroundColor =
                          'var(--theme-bg-tertiary)';
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (theme !== themeOption.name) {
                        e.currentTarget.style.backgroundColor = 'transparent';
                      }
                    }}
                  >
                    <div
                      className={`w-8 h-8 rounded-full ${themeOption.color} flex items-center justify-center text-white`}
                    >
                      {themeOption.icon}
                    </div>
                    <div className="flex-1 text-left">
                      <div
                        className="font-medium text-sm"
                        style={{ color: 'var(--theme-text-primary)' }}
                      >
                        {themeOption.label}
                      </div>
                      <div
                        className="text-xs"
                        style={{ color: 'var(--theme-text-secondary)' }}
                      >
                        {themeOption.desc}
                      </div>
                    </div>
                    {theme === themeOption.name && (
                      <motion.div
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        className="w-5 h-5 rounded-full flex items-center justify-center"
                        style={{ backgroundColor: 'var(--theme-accent)' }}
                      >
                        <div className="w-2 h-2 bg-white rounded-full" />
                      </motion.div>
                    )}
                  </motion.button>
                ))}
              </div>

              {/* info 预览区域 */}
              <div
                className="mt-4 pt-4 border-t"
                style={{ borderColor: 'var(--theme-border-primary)' }}
              >
                <div
                  className="text-xs mb-2"
                  style={{ color: 'var(--theme-text-secondary)' }}
                >
                  预览
                </div>
                <div className="flex space-x-2">
                  <div className="flex-1 h-8 bg-gradient-to-r from-blue-500 to-purple-500 rounded-lg"></div>
                  <div className="flex-1 h-8 bg-gradient-to-r from-gray-600 to-gray-800 rounded-lg"></div>
                  <div className="flex-1 h-8 bg-gradient-to-r from-cyan-500 to-blue-500 rounded-lg"></div>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
};
