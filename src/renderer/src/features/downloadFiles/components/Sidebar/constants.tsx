import React from 'react';
import {
  Cable,
  Download,
  FilePlus2,
  LayoutDashboard,
  Puzzle,
  RadioTower,
  Settings,
} from 'lucide-react';
import { localized } from '../../i18n';
import type { DownloadCenterNavKey } from '../../providers/useDownloadCenterNav';

/** 导航项定义 */
export interface NavItem {
  /** 页面键 */
  key: DownloadCenterNavKey;
  /** 文案 */
  label: string;
  /** 图标 */
  icon: React.ReactNode;
}

/** 主导航项 */
export const NAV_ITEMS: NavItem[] = localized([
  { key: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard /> },
  { key: 'downloads', label: 'Download', icon: <Download /> },
  { key: 'createTorrent', label: 'Create torrent', icon: <FilePlus2 /> },
  { key: 'plugins', label: 'Plugins', icon: <Puzzle /> },
  { key: 'trackers', label: 'Trackers', icon: <RadioTower /> },
  { key: 'integration', label: 'Extension integration', icon: <Cable /> },
  { key: 'settings', label: 'Settings', icon: <Settings /> },
]);
