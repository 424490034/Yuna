/**
 * Yuna IDE 独立入口脚本
 * 完全独立的 Electron 加载页面，与 src/renderer/src 无任何依赖
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { IdeFeature } from './src/features/ide';

/** IDE 根节点 */
const container = document.getElementById('root') as HTMLElement;

/** React 根实例 */
const root = createRoot(container);

root.render(<IdeFeature />);
