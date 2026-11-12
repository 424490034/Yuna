import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { AllReducers } from '../../../reducers';
import type { DefIcon } from '../../../reducers/apps';
import type { DownloadFilterKey } from '../pages/Downloads/types';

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
  /** 新增任务对话框是否打开 */
  addTaskOpen: boolean;
  /** 关闭新增任务对话框 */
  closeAddTask: () => void;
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
  const [collapsed, setCollapsed] = useState(false);
  // 新增任务对话框状态
  const [addTaskOpen, setAddTaskOpen] = useState(false);
  // 需要聚焦的任务
  const [focusTaskId, setFocusTaskId] = useState<string | null>(null);
  // 下载窗口状态
  const wnapp = useSelector((state: AllReducers) => state.apps.downloadFlat);
  // redux 派发器
  const dispatch = useDispatch();

  // 切换页面
  const navigate = useCallback((key: DownloadCenterNavKey) => {
    setNavKey(key);
  }, []);

  // 切换侧栏折叠
  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => !prev);
  }, []);

  // 打开新增任务
  const openAddTask = useCallback(() => {
    setAddTaskOpen(true);
  }, []);

  // 关闭新增任务
  const closeAddTask = useCallback(() => {
    setAddTaskOpen(false);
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
      addTaskOpen,
      closeAddTask,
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
      addTaskOpen,
      closeAddTask,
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
