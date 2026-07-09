import {
  openControlPanel,
  openFileExplorer,
  openMyComputer,
  openNetwork,
  openRecycleBin,
  openSettings,
  openUserProfiles,
} from '../../windowOrder';

export function getSystemInfo() {
  const systemList = [
    {
      label: '我的电脑',
      click: () => {
        openMyComputer();
      },
    },
    {
      label: '回收站',
      click: () => {
        openRecycleBin();
      },
    },
    {
      label: '控制面板',
      click: () => {
        openControlPanel();
      },
    },
    {
      label: '网络和共享中心',
      click: () => {
        openNetwork();
      },
    },
    {
      label: '资源管理器',
      click: () => {
        openFileExplorer();
      },
    },
    {
      label: '系统设置',
      click: () => {
        openSettings();
      },
    },
    {
      label: '用户文件夹',
      click: () => {
        openUserProfiles();
      },
    },
  ];

  return {
    label: '系统应用',
    submenu: systemList,
  };
}
