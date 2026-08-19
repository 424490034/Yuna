import React, { useEffect, useState, useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import Battery from '../../Shared/Battery';
import { Icon, Image } from '../../General';
import { AllReducers } from '../../../reducers';
import { IpcMainKey } from '../../../consts/ipcRenderer';
import {
  ipcRendererInvoke,
  ipcRendererListener,
} from '../../../utils/ipcRenderer/ipcBasics';
import type { ScanProgressState } from '../../../../../main/utils/nodeServer/types/desktopLnk';
import './back.scss';

/** BootScreen组件的属性接口 */
interface BootScreenProps {
  /** 方向标识，负数表示关机/重启方向 */
  dir: number;
}

/** LockScreen组件的属性接口 */
interface LockScreenProps {
  /** 方向标识，-1表示淡入动画 */
  dir: number;
}

/** 背景组件 - 渲染桌面壁纸背景 */
export const Background = (): React.ReactElement => {
  /** 从Redux获取壁纸状态 */
  const wall = useSelector((state: AllReducers) => state.wallpaper);

  return (
    <div
      className="background"
      style={{
        backgroundImage: `url(img/wallpaper/${wall.src})`,
      }}
    ></div>
  );
};

/** 开机画面组件 - 显示系统启动动画 */
export const BootScreen = (props: BootScreenProps): React.ReactElement => {
  /** Redux dispatch */
  const dispatch = useDispatch();
  /** 从Redux获取壁纸状态 */
  const wall = useSelector((state: AllReducers) => state.wallpaper);
  /** 黑屏状态 */
  const [blackout, setBlackOut] = useState(false);
  /** 扫描进度状态 */
  const [progress, setProgress] = useState<ScanProgressState>({
    status: 'idle',
    phase: 'scan',
    done: 0,
    total: 0,
    percent: 0,
    currentName: '',
  });

  /** 关机方向时延迟4秒进入黑屏 */
  useEffect(() => {
    if (props.dir < 0) {
      setTimeout(() => {
        setBlackOut(true);
      }, 4000);
    }
  }, [props.dir]);

  /** 黑屏后检测重启动作，执行开机流程 */
  useEffect(() => {
    if (props.dir < 0) {
      if (blackout) {
        if (wall.act === 'restart') {
          setTimeout(() => {
            setBlackOut(false);
            setTimeout(() => {
              dispatch({ type: 'WALLBOOTED' });
            }, 4000);
          }, 2000);
        }
      }
    }
  }, [blackout, props.dir, wall.act, dispatch]);

  // info 开机方向（非关机/重启）时执行扫描门控：等全部扫描完成或超时后进入桌面
  useEffect(() => {
    if (props.dir < 0) return;

    let timeout: ReturnType<typeof setTimeout> | null = null;
    let settled = false;

    // info 放行进入桌面（幂等，仅触发一次）
    const enterDesktop = (): void => {
      if (settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      dispatch({ type: 'WALLBOOTED' });
    };

    // info 20s 超时兜底，防扫描卡死阻塞开机
    timeout = setTimeout(enterDesktop, 20000);

    // info 挂载时先拉取当前状态，避免漏订阅 done 事件
    ipcRendererInvoke<ScanProgressState, void>(IpcMainKey.DesktopLnkScanState).then((state) => {
      if (state?.status === 'done') {
        enterDesktop();
        return;
      }
      if (state) setProgress(state);
    });

    // info 订阅扫描进度推送
    ipcRendererListener<ScanProgressState>(IpcMainKey.DesktopLnkScanProgress, (_e, state) => {
      // 兜底：payload 为空时忽略，避免渲染路径读 status 崩溃
      if (!state) return;
      setProgress(state);
      if (state.status === 'done' || state.status === 'error') enterDesktop();
    });

    return () => {
      if (timeout) clearTimeout(timeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.dir, dispatch]);

  return (
    <div className="bootscreen">
      <div className={blackout ? 'hidden' : ''}>
        <Image src="asset/bootlogo" w={180} />
        <div className="mt-48" id="loader">
          <svg
            className="progressRing"
            height={48}
            width={48}
            viewBox="0 0 16 16"
          >
            <circle cx="8px" cy="8px" r="7px"></circle>
          </svg>
        </div>
        <div className="progress-info">
          <div className="progress-main">
            {progress.status === 'done'
              ? '正在进入桌面'
              : progress.status === 'error'
                ? '应用加载失败，正在进入桌面'
                : `正在加载桌面应用 ${progress.percent}%`}
          </div>
          {progress.currentName ? (
            <div className="progress-sub">{progress.currentName}</div>
          ) : null}
        </div>
      </div>
    </div>
  );
};

/** 锁屏组件 - 显示锁屏界面，支持解锁操作 */
export const LockScreen = (props: LockScreenProps): React.ReactElement => {
  /** 锁屏激活状态 */
  const [lock, setLock] = useState(false);
  /** 解锁动画状态 */
  const [unlocked, setUnLock] = useState(false);
  /** 密码输入值（仅setter，值在输入时处理） */
  const [, setPass] = useState('');
  /** 密码类型：0=PIN码，1=密码 */
  const [passType, setType] = useState(1);
  /** 忘记密码弹窗状态（仅setter，预留功能） */
  const [, setForget] = useState(false);
  /** Redux dispatch */
  const dispatch = useDispatch();

  /** 从Redux获取用户信息 */
  const { name: userName, icon: userIcon } = useSelector(
    (state: AllReducers) => state.setting.person,
  );

  /** 锁屏交互事件处理 */
  const action = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      /** 获取点击目标的action标识 */
      const act = (e.target as HTMLElement).dataset.action ?? '';

      if (act === 'splash') setLock(true);
      else if (act === 'inpass') {
        /** 获取输入框的值 */
        let val = (e.target as HTMLInputElement).value;
        if (!passType) {
          val = val.substring(0, 4);
          val = !Number(val) ? '' : val;
        }

        setPass(val);
      } else if (act === 'forgot') setForget(true);
      else if (act === 'pinlock') setType(0);
      else if (act === 'passkey') setType(1);

      if (act === 'pinlock' || act === 'passkey') setPass('');
    },
    [passType],
  );

  /** 执行解锁流程 */
  const proceed = useCallback((): void => {
    setUnLock(true);
    setTimeout(() => {
      dispatch({ type: 'WALLUNLOCK' });
    }, 1000);
  }, [dispatch]);

  return (
    <div
      className={'lockscreen ' + (props.dir === -1 ? 'slowfadein' : '')}
      data-unlock={unlocked}
      style={{
        backgroundImage: `url(img/wallpaper/lock.jpg)`,
      }}
      onClick={action}
      data-action="splash"
      data-blur={lock}
    >
      <div className="splashScreen mt-40" data-faded={lock}>
        <div className="text-6xl font-semibold text-gray-100">
          {new Date().toLocaleTimeString('zh-CN', {
            hour: 'numeric',
            minute: 'numeric',
            hour12: true,
          })}
        </div>
        <div className="text-lg font-medium text-gray-200">
          {new Date().toLocaleDateString(undefined, {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
          })}
        </div>
      </div>
      <div className="fadeinScreen" data-faded={!lock} data-unlock={unlocked}>
        <Image
          className="rounded-full overflow-hidden"
          src={userIcon ? userIcon : 'img/asset/prof.jpg'}
          w={200}
          ext
        />
        <div className="mt-2 text-2xl font-medium text-gray-200">
          {userName}
        </div>
        <div className="flex items-center mt-6 signInBtn" onClick={proceed}>
          开始旅程
        </div>
      </div>
      <div className="bottomInfo flex">
        <Icon className="mx-2" src="wifi" ui width={16} invert />
        <Battery invert />
      </div>
    </div>
  );
};
