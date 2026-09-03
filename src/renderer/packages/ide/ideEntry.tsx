/**
 * Yuna IDE 独立入口脚本
 * 完全独立的 Electron 加载页面，与 src/renderer/src 无任何依赖
 * 对齐主应用 index.tsx 的包裹层角色：初始化 axios + 渲染根组件 App
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './src/App';
import { setupIdeAxios } from './src/config/setupAxios';

// info Async 前端全局样式（与 Async main.tsx 引入清单一致）：字体 + 主题 tokens/深浅/mac-codex + 动效 + 终端窗口 + 组件样式层
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import './src/features/async/styles/index.css';
import './src/features/async/styles/tokens.css';
import './src/features/async/styles/theme-dark.css';
import './src/features/async/styles/theme-light.css';
import './src/features/async/styles/motion.css';
import './src/features/async/styles/mac-codex.css';
import './src/features/async/styles/terminal-window.css';

// info 初始化 axios 全局配置（nodeServer /api 基址 + 拦截器）
setupIdeAxios();

/** IDE 根节点 */
const container = document.getElementById('root') as HTMLElement;

/** React 根实例 */
const root = createRoot(container);

root.render(<App />);
