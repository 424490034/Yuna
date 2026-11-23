import React from 'react';
import { DownloadI18nProvider } from './i18n';
import { DownloadAppearancePreferencesProvider } from './providers/DownloadAppearancePreferences';
import { DownloadFilesWindow } from './DownloadFilesWindow';
import { AddTaskWindow } from './AddTaskWindow';

/**
 * 下载中心窗口页面
 * 负责国际化、外观偏好上下文与窗口内容组装
 */
export const DownloadFilesPage = () => (
  <DownloadI18nProvider>
    <DownloadAppearancePreferencesProvider>
      <DownloadFilesWindow />
    </DownloadAppearancePreferencesProvider>
  </DownloadI18nProvider>
);

/**
 * 新建任务独立窗口页面
 * 与下载中心共享语言与外观上下文
 */
export const DownloadAddTaskPage = () => (
  <DownloadI18nProvider>
    <DownloadAppearancePreferencesProvider>
      <AddTaskWindow />
    </DownloadAppearancePreferencesProvider>
  </DownloadI18nProvider>
);
