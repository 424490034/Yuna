/**
 * 文件共享浏览器 — 独立入口脚本
 * 不加载 Electron Provider、Redux、Router，纯浏览器模式
 * 独立管理主题（ConfigProvider + theme algorithm）
 */
import './index.css';
import 'animate.css';
import React, { useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { ConfigProvider, theme } from 'antd';
import { FileBrowserPage } from './src/features/fileBrowser/index';
import { setupFileBrowserAxios } from './src/features/fileBrowser/utils/setupAxios';
import { useThemeMode } from './src/features/fileBrowser/hooks/useThemeMode';

/** 初始化 axios（使用当前页面 origin 作为 API 地址） */
setupFileBrowserAxios();

/**
 * 应用根组件
 * 独立管理主题，使用 ConfigProvider 包裹，不依赖 Electron Provider 链
 */
const AppRoot: React.FC = () => {
  const { isDark } = useThemeMode();

  /** 根据主题模式选择 antd 算法 */
  const algorithm = useMemo(
    () => (isDark ? theme.darkAlgorithm : theme.defaultAlgorithm),
    [isDark],
  );

  return (
    <ConfigProvider
      theme={{
        algorithm,
        token: {
          colorPrimary: '#2c68ff',
          borderRadius: 8,
        },
      }}
    >
      <FileBrowserPage />
    </ConfigProvider>
  );
};

/** 文件浏览器根节点 */
const container = document.getElementById('root') as HTMLElement;

/** React 根实例 */
const root = createRoot(container);

root.render(<AppRoot />);
