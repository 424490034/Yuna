import { t } from '../i18n';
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
import store, { AllReducers } from '../../../reducers';
import { IpcMainKey } from '../../../consts/ipcRenderer';
import { Storage } from '../../../utils/storage';
import { useMessage } from '../../../hooks/useMessage';
import { executeDownloadCommand } from '../commands/registry';
import type { DefIcon } from '../../../reducers/apps';
import type { DownloadFilterKey } from '../pages/Downloads/types';
import type {
  PendingTorrentPrefill,
  TaskPrefillInput,
  TorrentPrefillPayload,
} from '../components/AddTaskDialog/types';

/** 下载中心导航键 */
export type DownloadCenterNavKey =
  | 'dashboard'
  | 'downloads'
  | 'createTorrent'
  | 'plugins'
  | 'trackers'
  | 'integration'
  | 'settings'
  | 'notifications';

/** 下载筛选键 */
export type { DownloadFilterKey };

/** 系统入口事件负载 */
type DownloadCenterIngressPayload =
  | { kind: 'navigate'; navKey: 'downloads' | 'settings' }
  | { kind: 'add'; mode: 'links' | 'torrent'; url?: string }
  | { kind: 'task'; gid: string }
  | { kind: 'torrent'; file: TorrentPrefillPayload }
  | { kind: 'command'; commandId: string };

/** 入口事件订阅者 */
type IngressSubscriber = (payload: DownloadCenterIngressPayload) => void;

/** 入口事件订阅者集合 */
const ingressSubscribers = new Set<IngressSubscriber>();
/** 下载中心隐藏时暂存的入口事件 */
const ingressBacklog: DownloadCenterIngressPayload[] = [];
/** 入口桥是否已绑定 */
let ingressBridgeBound = false;

/** 显示下载中心窗口 */
const showDownloadCenter = (): void => {
  const app = store.getState().apps.downloadFlat;
  store.dispatch({ type: app.action, payload: 'front' });
};

/** 分发系统入口事件 */
const emitDownloadCenterIngress = (
  payload: DownloadCenterIngressPayload,
): void => {
  showDownloadCenter();
  if (ingressSubscribers.size === 0) {
    ingressBacklog.push(payload);
    return;
  }
  ingressSubscribers.forEach((subscriber) => subscriber(payload));
};

/** 通知主进程系统入口队列可以开始消费 */
const markDownloadCenterIngressReady = (): void => {
  void window.electron?.ipcRenderer.invokeMessage(
    IpcMainKey.DownloadCenterIngressReady,
  );
};

/** 等待后端就绪后再通知主进程，避免种子解析接口尚未启动 */
const waitBackendThenMarkIngressReady = (): void => {
  if (!window.electron?.ipcRenderer) {
    return;
  }
  let unsubscribe: (() => void) | undefined;
  let marked = false;
  const handleReady = (): void => {
    if (marked) {
      return;
    }
    marked = true;
    unsubscribe?.();
    unsubscribe = undefined;
    markDownloadCenterIngressReady();
  };
  unsubscribe = window.electron.ipcRenderer.on(
    IpcMainKey.BackendReady,
    handleReady,
  );
  void window.electron.ipcRenderer
    .invokeMessage(IpcMainKey.BackendIsReady)
    .then((ready: unknown) => {
      if (ready) {
        handleReady();
      }
    })
    .catch(() => undefined);
};

/** 绑定主进程入口事件，后端就绪后通知主进程消费 */
const bindDownloadCenterIngress = (): void => {
  if (ingressBridgeBound || !window.electron?.ipcRenderer) {
    return;
  }
  ingressBridgeBound = true;
  window.electron.ipcRenderer.on(
    IpcMainKey.DownloadCenterIngress,
    (...args: unknown[]) => {
      const payload = args[0] as DownloadCenterIngressPayload | undefined;
      if (payload) {
        emitDownloadCenterIngress(payload);
      }
    },
  );
  waitBackendThenMarkIngressReady();
};

// 模块加载即绑定，保证下载中心隐藏时也能接收并暂存系统入口
bindDownloadCenterIngress();

/** 导航上下文 */
interface DownloadCenterNavContextValue {
  /** 当前页面 */
  navKey: DownloadCenterNavKey;
  /** 切换页面 */
  navigate: (key: DownloadCenterNavKey) => void;
  /** 待打开的插件详情标识 */
  pluginId: string | null;
  /** 打开指定插件详情 */
  openPluginDetail: (pluginId: string | null) => void;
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
  /** 打开指定标签页的新增任务对话框 */
  openAddTaskTab: (tab: 'links' | 'torrent') => void;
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
  /** 系统入口带入的种子预填 */
  pendingTorrents: PendingTorrentPrefill[];
  /** 消费已加入种子队列的预填 */
  consumePendingTorrents: (ids: string[]) => void;
  enqueueTorrents: (payloads: TorrentPrefillPayload[]) => void;
  /** 新增任务默认标签页 */
  addTaskTab: 'links' | 'torrent';
  /** 需要聚焦的任务 */
  focusTaskId: string | null;
  /** 设置聚焦任务 */
  setFocusTaskId: (gid: string | null) => void;
  /** 需要聚焦的批次 */
  focusGroupId: string | null;
  /** 设置聚焦批次 */
  setFocusGroupId: (groupId: string | null) => void;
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
  // 待打开的插件详情标识
  const [pluginId, setPluginId] = useState<string | null>(null);
  // 当前下载筛选
  const [filter, setFilter] = useState<DownloadFilterKey>('all');
  // 侧栏折叠状态
  const [collapsed, setCollapsed] = useState(() =>
    Boolean(Storage.get('download-center-sidebar-collapsed', false)),
  );
  // 新增任务对话框状态
  const [addTaskOpen, setAddTaskOpen] = useState(false);
  // 重试预填数据
  const [addTaskPrefill, setAddTaskPrefill] = useState<TaskPrefillInput | null>(
    null,
  );
  // 外部协议带入的链接
  const [pendingUrl, setPendingUrl] = useState<string | null>(null);
  // 系统入口带入的种子预填
  const [pendingTorrents, setPendingTorrents] = useState<
    PendingTorrentPrefill[]
  >([]);
  // 新增任务默认标签页
  const [addTaskTab, setAddTaskTab] = useState<'links' | 'torrent'>('links');
  // 需要聚焦的任务
  const [focusTaskId, setFocusTaskId] = useState<string | null>(null);
  // 需要聚焦的批次
  const [focusGroupId, setFocusGroupId] = useState<string | null>(null);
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
    setPluginId(null);
  }, []);

  // 打开指定插件详情
  const openPluginDetail = useCallback((nextPluginId: string | null) => {
    setPluginId(nextPluginId);
    setNavKey('plugins');
  }, []);

  // 切换侧栏折叠
  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      Storage.set('download-center-sidebar-collapsed', next);
      return next;
    });
  }, []);

  // 打开新增任务
  const openAddTask = useCallback(() => {
    showDownloadCenter();
    setAddTaskTab('links');
    setAddTaskPrefill(null);
    setPendingUrl(null);
    setPendingTorrents([]);
    setAddTaskOpen(true);
  }, []);

  // 打开指定标签页的新增任务
  const openAddTaskTab = useCallback((tab: 'links' | 'torrent') => {
    showDownloadCenter();
    setAddTaskTab(tab);
    setAddTaskPrefill(null);
    setPendingUrl(null);
    setPendingTorrents([]);
    setAddTaskOpen(true);
  }, []);

  // 打开新增任务并带入重试预填数据
  const openAddTaskWithPrefill = useCallback((prefill: TaskPrefillInput) => {
    showDownloadCenter();
    setAddTaskTab('links');
    setAddTaskPrefill(prefill);
    setPendingUrl(null);
    setPendingTorrents([]);
    setAddTaskOpen(true);
  }, []);

  // 关闭新增任务
  const closeAddTask = useCallback(() => {
    setAddTaskOpen(false);
    setAddTaskPrefill(null);
    setPendingUrl(null);
    setPendingTorrents([]);
    setAddTaskTab('links');
  }, []);

  // 消费已加入种子队列的预填
  const consumePendingTorrents = useCallback((ids: string[]) => {
    const consumed = new Set(ids);
    setPendingTorrents((previous) =>
      previous.filter((item) => !consumed.has(item.id)),
    );
  }, []);

  // 将种子文件加入待处理列表并打开新建任务
  const enqueueTorrents = useCallback(
    (payloads: TorrentPrefillPayload[]) => {
      if (payloads.length === 0) {
        return;
      }
      const entries: PendingTorrentPrefill[] = payloads.map((file) => ({
        id: crypto.randomUUID(),
        ...file,
      }));
      showDownloadCenter();
      setNavKey('downloads');
      setAddTaskPrefill(null);
      setPendingUrl(null);
      setAddTaskTab('torrent');
      setPendingTorrents((previous) => [...previous, ...entries]);
      setAddTaskOpen(true);
    },
    [],
  );

  // 清空外部协议链接
  const clearPendingUrl = useCallback(() => {
    setPendingUrl(null);
  }, []);

  // 处理主进程系统入口事件
  const handleIngress = useCallback(
    (payload: DownloadCenterIngressPayload) => {
      switch (payload.kind) {
        case 'navigate':
          setNavKey(payload.navKey);
          break;
        case 'add': {
          showDownloadCenter();
          setNavKey('downloads');
          setAddTaskPrefill(null);
          setPendingUrl(payload.url ?? null);
          setPendingTorrents([]);
          setAddTaskTab(payload.mode);
          setAddTaskOpen(true);
          break;
        }
        case 'task':
          setFilter('all');
          setNavKey('downloads');
          setFocusTaskId(payload.gid);
          setFocusGroupId(null);
          break;
        case 'torrent': {
          const entry = { id: crypto.randomUUID(), ...payload.file };
          showDownloadCenter();
          setNavKey('downloads');
          setAddTaskPrefill(null);
          setPendingUrl(null);
          setAddTaskTab('torrent');
          setPendingTorrents((previous) => [...previous, entry]);
          setAddTaskOpen(true);
          break;
        }
        case 'command':
          executeDownloadCommand(payload.commandId);
          break;
      }
    },
    [],
  );

  // 订阅系统入口事件并在挂载时消费暂存事件
  useEffect(() => {
    ingressSubscribers.add(handleIngress);
    const backlog = ingressBacklog.splice(0);
    backlog.forEach(handleIngress);
    return () => {
      ingressSubscribers.delete(handleIngress);
    };
  }, [handleIngress]);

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
            { title?: string; body?: string; severity?: string } | undefined;
          const text = [notification?.title, notification?.body]
            .filter(Boolean)
            .join(': ');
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
          showDownloadCenter();
          setNavKey('downloads');
          setPendingUrl(payload.url);
          setAddTaskPrefill(null);
          setPendingTorrents([]);
          setAddTaskTab('links');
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
          const tab =
            payload.command === 'application:new-bt-task'
              ? 'torrent'
              : 'links';
          showDownloadCenter();
          setNavKey('downloads');
          setAddTaskPrefill(null);
          setPendingUrl(null);
          setPendingTorrents([]);
          setAddTaskTab(tab);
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
          { type?: string; data?: unknown } | undefined;
        if (payload?.type === 'task-focus') {
          const focus = payload.data as
            | { gid?: string; groupId?: string }
            | undefined;
          if (focus?.groupId) {
            setNavKey('downloads');
            setFocusGroupId(focus.groupId);
            setFocusTaskId(null);
            return;
          }
          if (focus?.gid) {
            setNavKey('downloads');
            setFocusTaskId(focus.gid);
            setFocusGroupId(null);
          }
          return;
        }
        if (payload?.type !== 'notification-added') {
          return;
        }
        const notification = payload.data as
          { title?: string; body?: string; severity?: string } | undefined;
        const text = [notification?.title, notification?.body]
          .filter(Boolean)
          .join(': ');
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
  const handleSetFilter = useCallback((nextFilter: DownloadFilterKey) => {
    setFilter(nextFilter);
    setNavKey('downloads');
  }, []);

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
      pluginId,
      openPluginDetail,
      filter,
      setFilter: handleSetFilter,
      collapsed,
      toggleCollapsed,
      wnapp,
      openAddTask,
      openAddTaskTab,
      openAddTaskWithPrefill,
      addTaskOpen,
      closeAddTask,
      addTaskPrefill,
      pendingUrl,
      clearPendingUrl,
      pendingTorrents,
      consumePendingTorrents,
      enqueueTorrents,
      addTaskTab,
      focusTaskId,
      setFocusTaskId,
      focusGroupId,
      setFocusGroupId,
    }),
    [
      navKey,
      handleNavigate,
      pluginId,
      openPluginDetail,
      filter,
      handleSetFilter,
      collapsed,
      toggleCollapsed,
      wnapp,
      openAddTask,
      openAddTaskTab,
      openAddTaskWithPrefill,
      addTaskOpen,
      closeAddTask,
      addTaskPrefill,
      pendingUrl,
      clearPendingUrl,
      pendingTorrents,
      consumePendingTorrents,
      enqueueTorrents,
      addTaskTab,
      focusTaskId,
      focusGroupId,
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
    throw new Error(
      t('useDownloadCenterNav must be used inside the download center'),
    );
  }
  return context;
};
