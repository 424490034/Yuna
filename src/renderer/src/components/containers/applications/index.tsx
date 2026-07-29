import React from 'react';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../../reducers';
import './tabs.scss';
import './tabs2.scss';
import './wnapp.scss';

export * from './apps/calculator';
export * from './apps/camera';
export * from './apps/explorer';
export * from './apps/getstarted';
export * from '../../../features/settings';
export * from '../../../features/notepad';
export * from './apps/taskmanager';
export * from './apps/whiteboard';
export * from '../../../consts/windowRouter';

/** 屏幕预览组件，显示任务栏预览窗口 */
export const ScreenPreview = (): React.ReactElement<any> => {
  /* 获取任务栏状态 */
  const tasks = useSelector((state: AllReducers) => state.taskbar);

  return (
    <div className="prevCont" style={{ left: tasks.prevPos + '%' }}>
      <div className="prevScreen" id="prevApp" data-show={tasks.prev && false}>
        <div id="prevsc"></div>
      </div>
    </div>
  );
};
