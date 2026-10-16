/**
 * 文件共享浏览器 — 页面入口
 *
 * 仅负责组装：渲染 FileBrowserContent。
 * 所有页面逻辑（状态管理、事件处理、数据获取）位于 FileBrowserContent 及其 hooks。
 */
import React from 'react';
import { FileBrowserContent } from './FileBrowserContent';

/** 文件共享浏览器页面 */
export const FileBrowserPage = (): React.ReactElement => (
  <FileBrowserContent />
);
