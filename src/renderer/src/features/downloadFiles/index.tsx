import React from 'react';
import { DownloadI18nProvider } from './i18n';
import { DownloadFilesWindow } from './DownloadFilesWindow';

/**
 * 下载中心窗口页面
 * 负责国际化上下文与窗口内容组装
 */
export const DownloadFilesPage = () => (
  <DownloadI18nProvider>
    <DownloadFilesWindow />
  </DownloadI18nProvider>
);
