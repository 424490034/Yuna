import React from 'react';
import { useDesktop } from '../../providers';
import { ManageEnhancedWindow } from '../ManageEnhancedWindow';

/**
 * 运行中的应用窗口渲染组件
 * 独立实现，使用 manageRemote 内部 providers 和组件
 */
export const AppWindows: React.FC = () => {
  // info 桌面上下文：获取全部应用列表
  const { apps } = useDesktop();

  // info 过滤出正在运行且未最小化的应用
  const runningApps = React.useMemo(
    () => apps.filter((app) => app.isRunning && !app.isMinimized),
    [apps],
  );

  return (
    <>
      {runningApps.map((app) => (
        <ManageEnhancedWindow key={app.id} appId={app.id} />
      ))}
    </>
  );
};
