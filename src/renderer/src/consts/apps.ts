import {
  ADD_TASK_WINDOW_ACTION,
  ADD_TASK_WINDOW_DIM,
  ADD_TASK_WINDOW_ICON,
} from '../features/downloadFiles/addTaskWindowModel';

export const gene_name = () =>
  Math.random().toString(36).substring(2, 10).toUpperCase();

const installed = JSON.parse(window.localStorage.getItem('installed') || '[]');

const apps = [
  {
    name: '开始',
    icon: 'home',
    type: 'action',
    action: 'STARTMENU',
  },
  {
    name: '搜索',
    icon: 'search',
    type: 'action',
    action: 'SEARCHMENU',
  },
  {
    name: '小组件',
    icon: 'widget',
    type: 'action',
    action: 'WIDGETS',
  },
  {
    name: '设置',
    icon: 'settings',
    type: 'app',
    action: 'SETTINGS',
  },
  {
    name: '任务管理器',
    icon: 'taskmanager',
    type: 'app',
    action: 'TASKMANAGER',
  },
  {
    name: '资源管理器',
    icon: 'explorer',
    type: 'app',
    action: 'EXPLORER',
  },
  {
    name: '浏览器',
    icon: 'edge',
    type: 'app',
    action: 'MSEDGE',
  },
  {
    name: '谷歌浏览器',
    icon: 'chrome',
    type: 'app',
    action: 'CHROME',
  },
  {
    name: '图片和视频',
    icon: 'imageAndVideo',
    type: 'app',
    action: 'IMAGE_AND_VIDEO',
  },
  {
    name: '项目管理',
    icon: 'project',
    type: 'app',
    action: 'PROJECT',
  },
  {
    name: '光影工坊',
    icon: 'videos',
    type: 'app',
    action: 'VIDEOS',
  },
  {
    name: '歌词工厂',
    icon: 'lyrics',
    type: 'app',
    action: 'LYRICS',
  },
  {
    name: '下载工厂',
    icon: 'downloadFlat',
    type: 'app',
    action: 'DOWNLOAD_FILES',
    payload: 'resize',
    dim: {
      width: 'min(914px, calc(100vw - 32px))',
      height: 'min(672px, calc(100vh - 120px))',
      top: 'max(48px, calc((100vh - min(672px, calc(100vh - 120px))) / 2))',
      left: 'max(16px, calc((100vw - min(914px, calc(100vw - 32px))) / 2))',
    },
  },
  {
    name: '新建下载任务',
    icon: ADD_TASK_WINDOW_ICON,
    type: 'app',
    action: ADD_TASK_WINDOW_ACTION,
    dim: ADD_TASK_WINDOW_DIM,
  },
  {
    name: '乐享投屏',
    icon: 'DLNAScreen',
    type: 'app',
    action: 'DLNASCREEN',
  },
  // {
  //   name: '播放器',
  //   icon: 'players',
  //   type: 'app',
  //   action: 'PLAYERS',
  // },
  {
    name: '乐享壁纸',
    icon: 'desktops',
    type: 'app',
    action: 'DESKTOPS',
  },
  {
    name: '乐享AI',
    icon: 'aiAgent',
    type: 'app',
    action: 'AIAGENT',
  },
  {
    name: '待办事项',
    icon: 'waitWork',
    type: 'app',
    action: 'WAITWORK',
  },
  {
    name: '共享文件',
    icon: 'shareFolder2',
    type: 'app',
    action: 'SHARE_FOLDER',
  },
  {
    name: 'OpenClaw',
    icon: 'openclaw',
    type: 'app',
    action: 'OPENCLAW',
  },
  // {
  //   name: 'Buy me a coffee',
  //   icon: 'buyme',
  //   type: 'app',
  //   action: 'EXTERNAL',
  //   payload: 'https://www.buymeacoffee.com/blueedgetechno',
  // },
  // {
  //   name: '应用商店',
  //   icon: 'store',
  //   type: 'app',
  //   action: 'WNSTORE',
  // },
  {
    name: '垃圾回收站',
    icon: 'bin0',
    type: 'app',
    action: 'MYRECYCLEBINFOLDER',
  },
  {
    name: '我的电脑',
    icon: 'win/user',
    type: 'short',
    action: 'MYCOMPUTER',
  },
  {
    name: '控制面板',
    icon: 'win/kzmb',
    type: 'short',
  },
  {
    name: '网络中心',
    icon: 'win/newwork',
    type: 'short',
  },
  {
    name: '计算器',
    icon: 'calculator',
    type: 'app',
    action: 'CALCUAPP',
  },
  // {
  //   name: 'Calendar',
  //   icon: 'calendar',
  //   type: 'app',
  // },
  {
    name: '相机',
    icon: 'camera',
    type: 'app',
    action: 'CAMERA',
  },
  // {
  //   name: 'Feedback',
  //   icon: 'feedback',
  //   type: 'app',
  // },
  {
    name: '快速上手',
    icon: 'getstarted',
    type: 'app',
    action: 'OOBE',
  },
  // {
  //   name: 'Groove Music',
  //   icon: 'groove',
  //   type: 'app',
  // },
  {
    name: '帮助',
    icon: 'help',
    type: 'app',
    action: 'EXTERNAL',
    payload: 'https://github.com/424490034/yuan-platform',
  },
  // {
  //   name: 'Yammer',
  //   icon: 'yammer',
  //   type: 'app',
  // },
  {
    name: '邮件',
    icon: 'mail',
    type: 'app',
    action: 'EXTERNAL',
  },
  // {
  //   name: 'Movies',
  //   icon: 'movies',
  //   type: 'app',
  // },
  // {
  //   name: 'Xbox',
  //   icon: 'xbox',
  //   type: 'app',
  // },
  // {
  //   name: 'Office',
  //   icon: 'msoffice',
  //   type: 'app',
  // },
  // {
  //   name: 'Narrator',
  //   icon: 'narrator',
  //   type: 'app',
  // },
  // {
  //   name: 'News',
  //   icon: 'news',
  //   type: 'app',
  // },
  {
    name: '记事本',
    icon: 'notepad',
    type: 'app',
    action: 'NOTEPAD',
  },
  // {
  //   name: 'Sticky Notes',
  //   icon: 'notes',
  //   type: 'app',
  // },
  // {
  //   name: 'OneDrive',
  //   icon: 'oneDrive',
  //   type: 'app',
  // },
  // {
  //   name: 'OneNote',
  //   icon: 'onenote',
  //   type: 'app',
  // },
  // {
  //   name: 'Outlook',
  //   icon: 'outlook',
  //   type: 'app',
  // },
  // {
  //   name: 'People',
  //   icon: 'people',
  //   type: 'app',
  // },
  // {
  //   name: 'Photos',
  //   icon: 'photos',
  //   type: 'app',
  // },
  // {
  //   name: 'Pinterest',
  //   icon: 'pinterest',
  //   type: 'app',
  //   action: 'EXTERNAL',
  //   payload: 'https://www.pinterest.com/blueedgetechno/',
  // },
  // {
  //   name: 'Security',
  //   icon: 'security',
  //   type: 'app',
  // },
  // {
  //   name: '音乐播放器',
  //   icon: 'spotify',
  //   type: 'app',
  //   action: 'SPOTIFY',
  // },
  // {
  //   name: 'Sharepoint',
  //   icon: 'share',
  //   type: 'app',
  // },
  // {
  //   name: 'Skype',
  //   icon: 'skype',
  //   type: 'app',
  // },
  // {
  //   name: 'Snipping Tool',
  //   icon: 'snip',
  //   type: 'app',
  // },
  // {
  //   name: 'Twitter',
  //   icon: 'twitter',
  //   type: 'app',
  //   action: 'EXTERNAL',
  //   payload: 'https://twitter.com/blueedgetechno',
  // },
  // {
  //   name: 'Teams',
  //   icon: 'teams',
  //   type: 'app',
  // },
  {
    name: '命令提示符',
    icon: 'terminal',
    type: 'app',
    action: 'TERMINAL',
  },
  // {
  //   name: 'Tips',
  //   icon: 'tips',
  //   type: 'app',
  // },
  // {
  //   name: 'To Do',
  //   icon: 'todo',
  //   type: 'app',
  // },
  // {
  //   name: 'Maps',
  //   icon: 'maps',
  //   type: 'app',
  // },
  // {
  //   name: 'Voice Recorder',
  //   icon: 'voice',
  //   type: 'app',
  // },
  // {
  //   name: 'Weather',
  //   icon: 'weather',
  //   type: 'app',
  // },
  {
    name: '画板',
    icon: 'board',
    type: 'app',
    action: 'WHITEBOARD',
  },
  // {
  //   name: 'Cortana',
  //   icon: 'cortana',
  //   type: 'app',
  // },
  {
    name: 'GitHub',
    icon: 'github',
    type: 'app',
    action: 'EXTERNAL',
    payload: 'https://github.com/424490034',
  },
  // {
  //   name: 'Unescape',
  //   icon: 'unescape',
  //   type: 'action',
  //   action: 'EXTERNAL',
  //   payload: 'https://blueedge.me/unescape',
  // },
  // {
  //   name: 'Discord',
  //   icon: 'discord',
  //   type: 'app',
  //   action: 'DISCORD',
  // },
];

for (let i = 0; i < installed.length; i++) {
  installed[i].action = gene_name();
  apps.push(installed[i]);
}

export default apps;
