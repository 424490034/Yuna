import React from 'react';
import { LTCTabKeys } from '../consts/tab';
import { DownloadPage } from './DownloadPage';
import { SettingsPage } from './SettingsPage';

export const LTCTabPages = {
  [LTCTabKeys.Download]: DownloadPage,
  [LTCTabKeys.Settings]: SettingsPage,
  [LTCTabKeys.History]: () => <div>23</div>,
};
