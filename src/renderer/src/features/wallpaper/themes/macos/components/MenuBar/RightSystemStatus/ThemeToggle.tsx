import { motion, AnimatePresence } from 'framer-motion';
import React, { useRef } from 'react';
import { useTheme } from '../../../providers';
import { IconPack } from '../../../../../../../components/Icon';
import { SunOne, Moon, Platte as PaletteIcon } from '@icon-park/react';
import { useMenubarPopupMutex } from '../../../hooks/useMenubarPopupMutex';
import { useMacOSSettings } from '../../../hooks/useMacOSSettings';
import { useMenuBarPopupLayout } from '../useMenuBarPopupLayout';

type Theme = 'light' | 'dark' | 'blue';

export const ThemeToggle = () => {
  const { theme, setTheme } = useTheme();
  const { menuBarPosition } = useMacOSSettings();
  const anchorRef = useRef<HTMLButtonElement>(null);
  const { isOpen, toggle, close } = useMenubarPopupMutex('theme-toggle');
  const popupLayout = useMenuBarPopupLayout(menuBarPosition, anchorRef);

  const themes: {
    name: Theme;
    icon: React.ReactNode;
    label: string;
    color: string;
  }[] = [
    {
      name: 'light',
      icon: <IconPack Comp={SunOne} size={16} color="white" />,
      label: '浅色',
      color: 'bg-gradient-to-br from-yellow-400 to-orange-400',
    },
    {
      name: 'dark',
      icon: <IconPack Comp={Moon} size={16} color="white" />,
      label: '深色',
      color: 'bg-gradient-to-br from-gray-700 to-gray-900',
    },
    {
      name: 'blue',
      icon: <IconPack Comp={PaletteIcon} size={16} color="white" />,
      label: '蓝色',
      color: 'bg-gradient-to-br from-blue-400 to-cyan-400',
    },
  ];

  const handleThemeChange = (newTheme: Theme) => {
    setTheme(newTheme);
    close();
  };

  const currentThemeConfig = themes.find((t) => t.name === theme) || themes[0];

  return (
    <div className="relative">
      {/* 主题切换按钮 */}
      <motion.button
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        ref={anchorRef}
        onClick={() => {
          popupLayout.updateAnchorRect();
          toggle();
        }}
        className="flex items-center space-x-2 px-3 h-8 rounded-lg transition-colors backdrop-blur-sm"
        style={{
          backgroundColor: 'var(--theme-glass-bg)', borderRadius: 'var(--wacos-cc-panel-radius)',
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
            {/* 背景遮罩 */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className={popupLayout.overlayClassName}
              onClick={close}
            />

            {/* 主题选择弹窗 */}
            <motion.div
              initial={popupLayout.initial}
              animate={popupLayout.animate}
              exit={popupLayout.exit}
              transition={popupLayout.transition}
              className={`${popupLayout.popupClassName} w-64 backdrop-blur-2xl shadow-2xl border p-4`}
              style={{
                ...popupLayout.popupStyle,
                backgroundColor: 'var(--theme-glass-bg)', borderRadius: 'var(--wacos-cc-panel-radius)',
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
                        {themeOption.name === 'light' && '明亮的浅色界面'}
                        {themeOption.name === 'dark' && '优雅的深色界面'}
                        {themeOption.name === 'blue' && '清新的蓝色界面'}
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

              {/* 预览区域 */}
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
