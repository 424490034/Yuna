import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { AllReducers } from '../../../reducers';
import { IpcMainKey } from '../../../consts/ipcRenderer';
import { Storage } from '../../../utils/storage';
import { useMessage } from '../../../hooks/useMessage';
import type { DefIcon } from '../../../reducers/apps';
import type { DownloadFilterKey } from '../pages/Downloads/types';
import type { TaskPrefillInput } from '../components/AddTaskDialog/types';

/** 下载中心导航键 */
export type DownloadCenterNavKey =
  | 'dashboard'
  | 'downloads'
  | 'trackers'
  | 'settings'
  | 'notifications';

/** 下载筛选键 */
export type { DownloadFilterKey };

/** 导航上下文 */
interface DownloadCenterNavContextValue {
  /** 当前页面 */
  navKey: DownloadCenterNavKey;
  /** 切换页面 */
  navigate: (key: DownloadCenterNavKey) => void;
  /** 当前下载筛选 */
  filter: DownloadFilterKey;
  /** 切换下载筛选 */
  setFilter: (filter: DownloadFilterKey) => void;
  /** 侧栏是否折叠 */
  collapsed: boolean;
  /** 切换侧栏折叠 */
  toggleCollapsed: () => void;
  /** 当前下载窗口状态 */
  wnapp: DefIcon;
  /** 打开新增任务对话框 */
  openAddTask: () => void;
  /** 打开新增任务对话框并带入重试预填数据 */
  openAddTaskWithPrefill: (prefill: TaskPrefillInput) => void;
  /** 新增任务对话框是否打开 */
  addTaskOpen: boolean;
  /** 关闭新增任务对话框 */
  closeAddTask: () => void;
  /** 重试预填数据 */
  addTaskPrefill: TaskPrefillInput | null;
  /** 外部协议带入的链接 */
  pendingUrl: string | null;
  /** 清空外部协议链接 */
  clearPendingUrl: () => void;
  /** 需要聚焦的任务 */
  focusTaskId: string | null;
  /** 设置聚焦任务 */
  setFocusTaskId: (gid: string | null) => void;
}

/** 导航上下文默认值 */
const DownloadCenterNavContext =
  createContext<DownloadCenterNavContextValue | null>(null);

/** 导航上下文提供者属性 */
interface DownloadCenterNavProviderProps {
  children: React.ReactNode;
}

/**
 * 下载中心导航上下文提供者
 * @param props 提供者属性
 * @returns 上下文提供者
 */
export const DownloadCenterNavProvider: React.FC<
  DownloadCenterNavProviderProps
> = ({ children }: DownloadCenterNavProviderProps) => {
  // 当前页面
  const [navKey, setNavKey] = useState<DownloadCenterNavKey>('downloads');
  // 当前下载筛选
  const [filter, setFilter] = useState<DownloadFilterKey>('all');
  // 侧栏折叠状态
  const [collapsed, setCollapsed] = useState(() =>
    Boolean(Storage.get('download-center-sidebar-collapsed', false)),
  );
  // 新增任务对话框状态
  const [addTaskOpen, setAddTaskOpen] = useState(false);
  // 重试预填数据
  const [addTaskPrefill, setAddTaskPrefill] =
    useState<TaskPrefillInput | null>(null);
  // 外部协议带入的链接
  const [pendingUrl, setPendingUrl] = useState<string | null>(null);
  // 需要聚焦的任务
  const [focusTaskId, setFocusTaskId] = useState<string | null>(null);
  // 下载窗口状态
  const wnapp = useSelector((state: AllReducers) => state.apps.downloadFlat);
  // redux 派发器
  const dispatch = useDispatch();
  // 消息提示
  const message = useMessage();
  const messageRef = useRef(message);
  messageRef.current = message;

  // 切换页面
  const navigate = useCallback((key: DownloadCenterNavKey) => {
    setNavKey(key);
  }, []);

  // 切换侧栏折叠
  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      Storage.set('download-center-sidebar-collapsed', next);
      return next;
    });
  }, []);

  // 侧栏折叠快捷键
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'b'
      ) {
        event.preventDefault();
        toggleCollapsed();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [toggleCollapsed]);

  // 打开新增任务
  const openAddTask = useCallback(() => {
    setAddTaskPrefill(null);
    setAddTaskOpen(true);
  }, []);

  // 打开新增任务并带入重试预填数据
  const openAddTaskWithPrefill = useCallback((prefill: TaskPrefillInput) => {
    setAddTaskPrefill(prefill);
    setAddTaskOpen(true);
  }, []);

  // 关闭新增任务
  const closeAddTask = useCallback(() => {
    setAddTaskOpen(false);
    setAddTaskPrefill(null);
  }, []);

  // 清空外部协议链接
  const clearPendingUrl = useCallback(() => {
    setPendingUrl(null);
  }, []);

  // 监听外部协议请求
  useEffect(() => {
    const unsubscribe = window.electron?.ipcRenderer.on(
      IpcMainKey.Aria2ProtocolUrl,
      (...args: unknown[]) => {
        const payload = args[0] as
          | {
              kind?: string;
              url?: string;
              command?: string;
              type?: string;
              data?: unknown;
            }
          | undefined;
        if (!payload) {
          return;
        }
        if (payload.type === 'notification-added') {
          const notification = payload.data as
            | { title?: string; body?: string; severity?: string }
            | undefined;
          const text = [notification?.title, notification?.body]
            .filter(Boolean)
            .join('：');
          if (text) {
            if (notification?.severity === 'error') {
              messageRef.current.error(text);
            } else if (notification?.severity === 'warning') {
              messageRef.current.warning(text);
            } else {
              messageRef.current.info(text);
            }
          }
          return;
        }
        if (payload.kind === 'url' && payload.url) {
          setNavKey('downloads');
          setPendingUrl(payload.url);
          setAddTaskPrefill(null);
          setAddTaskOpen(true);
          return;
        }
        if (payload.kind !== 'command') {
          return;
        }
        if (
          payload.command === 'application:new-task' ||
          payload.command === 'application:new-bt-task'
        ) {
          setNavKey('downloads');
          setAddTaskPrefill(null);
          setAddTaskOpen(true);
          return;
        }
        if (payload.command === 'application:task-list') {
          setNavKey('downloads');
          return;
        }
        if (
          payload.command === 'application:preferences' ||
          payload.command === 'application:about'
        ) {
          setNavKey('settings');
        }
      },
    );
    return () => {
      unsubscribe?.();
    };
  }, []);

  // 监听任务通知并展示轻提示
  useEffect(() => {
    const unsubscribe = window.electron?.ipcRenderer.on(
      IpcMainKey.Aria2MonitorEvent,
      (...args: unknown[]) => {
        const payload = args[0] as
          | { type?: string; data?: unknown }
          | undefined;
        if (payload?.type === 'task-focus') {
          const focus = payload.data as { gid?: string } | undefined;
          if (focus?.gid) {
            setNavKey('downloads');
            setFocusTaskId(focus.gid);
          }
          return;
        }
        if (payload?.type !== 'notification-added') {
          return;
        }
        const notification = payload.data as
          | { title?: string; body?: string; severity?: string }
          | undefined;
        const text = [notification?.title, notification?.body]
          .filter(Boolean)
          .join('：');
        if (!text) {
          return;
        }
        if (notification?.severity === 'error') {
          messageRef.current.error(text);
        } else if (notification?.severity === 'warning') {
          messageRef.current.warning(text);
        } else {
          messageRef.current.info(text);
        }
      },
    );
    return () => {
      unsubscribe?.();
    };
  }, []);

  // 切换下载筛选并回到下载页
  const handleSetFilter = useCallback(
    (nextFilter: DownloadFilterKey) => {
      setFilter(nextFilter);
      setNavKey('downloads');
    },
    [],
  );

  // 切换页面时置顶窗口
  const handleNavigate = useCallback(
    (key: DownloadCenterNavKey) => {
      dispatch({ type: wnapp.action, payload: 'front' });
      navigate(key);
    },
    [dispatch, navigate, wnapp.action],
  );

  // 汇总上下文值
  const value = useMemo<DownloadCenterNavContextValue>(
    () => ({
      navKey,
      navigate: handleNavigate,
      filter,
      setFilter: handleSetFilter,
      collapsed,
      toggleCollapsed,
      wnapp,
      openAddTask,
      openAddTaskWithPrefill,
      addTaskOpen,
      closeAddTask,
      addTaskPrefill,
      pendingUrl,
      clearPendingUrl,
      focusTaskId,
      setFocusTaskId,
    }),
    [
      navKey,
      handleNavigate,
      filter,
      handleSetFilter,
      collapsed,
      toggleCollapsed,
      wnapp,
      openAddTask,
      openAddTaskWithPrefill,
      addTaskOpen,
      closeAddTask,
      addTaskPrefill,
      pendingUrl,
      clearPendingUrl,
      focusTaskId,
    ],
  );

  return (
    <DownloadCenterNavContext.Provider value={value}>
      {children}
    </DownloadCenterNavContext.Provider>
  );
};

/**
 * 使用下载中心导航上下文
 * @returns 导航上下文
 */
export const useDownloadCenterNav = () => {
  const context = useContext(DownloadCenterNavContext);
  if (!context) {
    throw new Error('useDownloadCenterNav 必须在下载中心内部使用');
  }
  return context;
};
