import { CSSProperties } from 'styled-components';
import icons from '../consts/apps';

const { taskbar, desktop, pinned, recent } = {
  taskbar: (window.localStorage.getItem('taskbar') &&
    JSON.parse(window.localStorage.getItem('taskbar') as string)) || [
    // '设置',
    '资源管理器',
    '浏览器',
  ],
  desktop: (window.localStorage.getItem('desktop') &&
    JSON.parse(window.localStorage.getItem('desktop') as string)) || [
    '我的电脑',
    '垃圾回收站',
    '资源管理器',
    '图片和视频',
    '项目管理',
    '光影工坊',
    '下载工厂',
    '共享文件',
    '乐享投屏',
    '乐享AI',
    'OpenClaw',
    'Super Agent',
    '播放器',
    '乐享壁纸',
    '歌词工厂',
    // '待办事项',
    '浏览器',
    'Github',
  ],
  pinned: (window.localStorage.getItem('pinned') &&
    JSON.parse(window.localStorage.getItem('pinned') as string)) || [
    '乐享壁纸',
    '快速上手',
    '任务管理器',
    '邮件',
    // '设置',
    '记事本',
    '画板',
    '计算器',
    '资源管理器',
    '命令提示符',
    'Github',
    '相机',
  ],
  recent: (window.localStorage.getItem('recent') &&
    JSON.parse(window.localStorage.getItem('recent') as string)) || [
    '项目管理',
    '命令提示符',
    'Github',
    '资源管理器',
    '乐享壁纸',
  ],
};

export const taskApps = icons.filter((x) => taskbar.includes(x.name));

export const desktopApps = icons
  .filter((x) => desktop.includes(x.name))
  .sort((a, b) => {
    return desktop.indexOf(a.name) > desktop.indexOf(b.name) ? 1 : -1;
  });

export const pinnedApps = icons
  .filter((x) => pinned.includes(x.name))
  .sort((a, b) => {
    return pinned.indexOf(a.name) > pinned.indexOf(b.name) ? 1 : -1;
  });

export const recentApps = icons
  .filter((x) => recent.includes(x.name))
  .sort((a, b) => {
    return recent.indexOf(a.name) > recent.indexOf(b.name) ? 1 : -1;
  });

export type AllApps = {
  name: string;
  icon: string;
  type: string;
  action?: string;
  payload?: string;
  url?: string | null;
  dir?: string;
  dim?: CSSProperties;
  lastUsed?: number;
  empty?: boolean;
};

export const allApps: AllApps[] = icons.filter((app: AllApps) => {
  return app.type === 'app';
});

export const dfApps = {
  taskbar,
  desktop,
  pinned,
  recent,
};
