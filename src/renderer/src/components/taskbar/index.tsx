import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Icon } from '../General';
import Battery from '../Shared/Battery';
import { AllReducers } from '../../reducers';
import { AllApps } from '../../utils/afApps';
import { DefIcon } from '../../reducers/apps';
import './taskbar.scss';

/** 带任务栏标记的应用图标类型 */
type TaskbarDefIcon = DefIcon & { task?: boolean };

/** 带任务栏标记的应用状态类型 */
type TaskbarDefState = { [name: string]: TaskbarDefIcon } & { hz: number };

/** 任务栏组件 */
const Taskbar = (): React.ReactElement<any> => {
  /** 获取任务栏状态 */
  const tasks = useSelector((state: AllReducers) => state.taskbar);
  /** 获取应用状态并标记任务栏中的应用 */
  const apps = useSelector((state: AllReducers) => {
    const tmpApps: TaskbarDefState = { ...state.apps } as TaskbarDefState;
    for (let i = 0; i < state.taskbar.apps.length; i++) {
      tmpApps[state.taskbar.apps[i].icon].task = true;
    }
    return tmpApps;
  });
  /** Redux dispatch */
  const dispatch = useDispatch();

  /** 显示应用预览 */
  const showPrev = (event: React.MouseEvent<HTMLDivElement>): void => {
    let ele: HTMLElement | null = event.target as HTMLElement;
    while (ele && ele.getAttribute('data-value') === null) {
      ele = ele.parentElement;
    }

    const appPrev = ele?.getAttribute('data-value') ?? '';
    const xpos = window.scrollX + (ele?.getBoundingClientRect().left ?? 0);

    const offsetx = Math.round((xpos * 10000) / window.innerWidth) / 100;

    dispatch({
      type: 'TASKPSHOW',
      payload: {
        app: appPrev,
        pos: offsetx,
      },
    });
  };

  /** 隐藏应用预览 */
  const hidePrev = (): void => {
    dispatch({ type: 'TASKPHIDE' });
  };

  /** 点击派发action事件 */
  const clickDispatch = (event: React.MouseEvent<HTMLElement>): void => {
    const action = {
      type: event.currentTarget.dataset.action ?? '',
      payload: event.currentTarget.dataset.payload,
    };
    if (action.type) {
      dispatch(action);
    }
  };

  /** 当前时间 */
  const [time, setTime] = useState(new Date());

  /** 定时更新时间 */
  useEffect(() => {
    const interval = setInterval(() => {
      setTime(new Date());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="taskbar">
      <div className="taskcont">
        <div className="tasksCont" data-menu="task" data-side={tasks.align}>
          <div className="tsbar" onMouseOut={hidePrev}>
            <Icon className="tsIcon" src="home" width={24} click="STARTOGG" />
            {tasks.search ? (
              <Icon
                click="STARTSRC"
                className="tsIcon searchIcon"
                icon="taskSearch"
              />
            ) : null}
            {/* {tasks.widgets ? (
              <Icon
                className="tsIcon widget drag-region"
                src="widget"
                width={24}
              />
            ) : null} */}
            {tasks.widgets ? (
              <div className="drag-region widget">
                <Icon className="tsIcon " src="widget" width={24} />
              </div>
            ) : null}
            {tasks.apps.map((task: AllApps, i: number) => {
              const isHidden = apps[task.icon].hide;
              const isActive = apps[task.icon].z === apps.hz;
              return (
                <div
                  key={i}
                  onMouseOver={
                    (!isActive && !isHidden && showPrev) || undefined
                  }
                  data-value={task.icon}
                  title={task.name}
                >
                  <Icon
                    className="tsIcon"
                    width={24}
                    open={isHidden ? undefined : true}
                    click={task.action}
                    active={isActive}
                    payload="togg"
                    src={task.icon}
                  />
                </div>
              );
            })}
            {Object.keys(apps).map((key, i) => {
              let isActive = false;
              if (key !== 'hz') {
                isActive = apps[key].z === apps.hz;
              }
              return key !== 'hz' &&
                key !== 'undefined' &&
                !apps[key].task &&
                !apps[key].hide ? (
                <div
                  key={i}
                  onMouseOver={(!isActive && showPrev) || undefined}
                  data-value={apps[key].icon}
                >
                  <Icon
                    className="tsIcon flex align-center justify-center"
                    width={24}
                    active={isActive}
                    click={apps[key].action}
                    payload="togg"
                    open="true"
                    src={apps[key].icon}
                  />
                </div>
              ) : null;
            })}
          </div>
        </div>
        <div className="taskright">
          <div
            className="px-2 prtclk handcr hvlight flex"
            onClick={clickDispatch}
            data-action="BANDTOGG"
          >
            <Icon fafa="faChevronUp" width={10} />
          </div>
          <div
            className="prtclk handcr my-1 px-1 hvlight flex rounded"
            onClick={clickDispatch}
            data-action="PANETOGG"
          >
            <Icon className="taskIcon" src="wifi" ui width={16} />
            <Icon
              className="taskIcon"
              src={'audio' + tasks.audio}
              ui
              width={16}
            />
            <Battery />
          </div>

          <div
            className="taskDate m-1 handcr prtclk rounded hvlight"
            onClick={clickDispatch}
            data-action="CALNTOGG"
          >
            <div>
              {time.toLocaleTimeString('zh-CN', {
                hour: 'numeric',
                minute: 'numeric',
              })}
            </div>
            <div>
              {time.toLocaleDateString('zh-CN', {
                year: '2-digit',
                month: '2-digit',
                day: 'numeric',
              })}
            </div>
          </div>
          <Icon className="graybd my-4" ui width={6} click="SHOWDSK" pr />
        </div>
      </div>
    </div>
  );
};

export default Taskbar;
