import { t } from '../../../i18n';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  useGetActiveTaskList,
  useGetWaitingTaskList,
  useGetStoppedTaskList,
} from '../../../../../apis/aria2/query';
import { useQueryActivity } from '../../../../../apis/aria2/downloader';
import { IpcMainKey } from '../../../../../consts/ipcRenderer';
import type { TaskInfo } from '../../../../../apis/aria2/query';
import type {
  Aria2MonitorEventPayload,
  Aria2MonitorTask,
} from '../../../../../../../main/utils/aria2/types/monitor';
import { toTaskView } from '../utils';
import type { DownloadTaskView } from '../types';
import { groupDownloadTasks } from '../utils/groups';

/** 任务查询字段 */
const TASK_KEYS = [
  'gid',
  'status',
  'totalLength',
  'completedLength',
  'downloadSpeed',
  'uploadSpeed',
  'connections',
  'dir',
  'errorCode',
  'errorMessage',
  'files',
  'bittorrent',
  'seeder',
  'numSeeders',
];

/**
 * 将接口任务转换为监控任务
 * @param task 接口任务
 * @returns 监控任务
 */
const fromTaskInfo = (task: TaskInfo): Aria2MonitorTask => {
  const firstPath = task.files?.[0]?.path ?? '';
  const segments = firstPath.replace(/\\/g, '/').split('/').filter(Boolean);
  const name =
    task.bittorrent?.info?.name || segments[segments.length - 1] || task.gid;

  return {
    gid: task.gid,
    ...(task.source ? { source: task.source } : {}),
    ...(task.group ? { group: task.group } : {}),
    name,
    status: (task.status as Aria2MonitorTask['status']) ?? 'waiting',
    totalLength: Number(task.totalLength ?? 0),
    completedLength: Number(task.completedLength ?? 0),
    downloadSpeed: Number(task.downloadSpeed ?? 0),
    uploadSpeed: Number(task.uploadSpeed ?? 0),
    connections: Number(task.connections ?? 0),
    dir: task.dir ?? '',
    errorCode: task.errorCode ?? '0',
    errorMessage: task.errorMessage ?? '',
    isBitTorrent: task.bittorrent !== undefined,
    seeder: task.seeder === 'true',
    numSeeders: Number(task.numSeeders ?? 0),
    uris: [
      ...new Set(
        (task.files ?? []).flatMap((file) =>
          (file.uris ?? [])
            .map((item) => item.uri ?? '')
            .filter(Boolean),
        ),
      ),
    ],
    infoHash: task.infoHash,
    createdAt: 0,
  };
};

/**
 * 下载任务数据
 * 初次读取接口快照，随后由主进程监控事件驱动
 * @returns 任务列表与加载状态
 */
export const useDownloadTasks = () => {
  // 监控任务快照
  const [monitorTasks, setMonitorTasks] = useState<Aria2MonitorTask[]>([]);
  // 是否已收到监控事件
  const [receivedEvent, setReceivedEvent] = useState(false);
  // 引擎是否在线
  const [engineOnline, setEngineOnline] = useState(true);
  // 接口快照是否已完成
  const [snapshotReady, setSnapshotReady] = useState(false);

  // 接口快照（引擎未就绪时兜底）
  const [activeResult, refetchActive] = useGetActiveTaskList({
    keys: TASK_KEYS,
  });
  const [waitingResult, refetchWaiting] = useGetWaitingTaskList({
    keys: TASK_KEYS,
  });
  const [stoppedResult, refetchStopped] = useGetStoppedTaskList({
    keys: TASK_KEYS,
  });
  // 活动事件用于补齐创建/完成时间
  const [activityResult, refetchActivity] = useQueryActivity({
    dayCount: 371,
    sampleLimit: 1,
  });

  // 汇总接口快照加载状态与错误
  const snapshotLoading =
    activeResult.loading || waitingResult.loading || stoppedResult.loading;
  const snapshotError =
    activeResult.error ?? waitingResult.error ?? stoppedResult.error;

  // 快照完成标记：空数组或错误都视为已完成，避免永久加载
  useEffect(() => {
    if (snapshotLoading) {
      return;
    }
    if (
      activeResult.data !== undefined ||
      waitingResult.data !== undefined ||
      stoppedResult.data !== undefined ||
      snapshotError
    ) {
      setSnapshotReady(true);
    }
  }, [
    activeResult.data,
    snapshotError,
    snapshotLoading,
    stoppedResult.data,
    waitingResult.data,
  ]);

  // 订阅主进程任务事件
  useEffect(() => {
    const unsubscribe = window.electron?.ipcRenderer.on(
      IpcMainKey.Aria2MonitorEvent,
      (...args: unknown[]) => {
        const payload = args[0] as Aria2MonitorEventPayload | undefined;
        if (!payload) {
          return;
        }
        if (payload.type === 'task-updated') {
          setReceivedEvent(true);
          setMonitorTasks(payload.data as Aria2MonitorTask[]);
        }
        if (payload.type === 'activity-updated') {
          void refetchActivity({ data: { dayCount: 371, sampleLimit: 1 } });
        }
        if (payload.type === 'engine-state') {
          const state = payload.data as { online?: boolean };
          if (!state.online) {
            // 引擎离线时回退接口快照，避免列表冻结在监控快照
            setEngineOnline(false);
            setReceivedEvent(false);
            setSnapshotReady(false);
            void refetchActive({ data: { keys: TASK_KEYS } });
            void refetchWaiting({ data: { keys: TASK_KEYS } });
            void refetchStopped({ data: { keys: TASK_KEYS } });
          } else {
            setEngineOnline(true);
          }
        }
      },
    );

    return () => {
      unsubscribe?.();
    };
  }, [refetchActive, refetchActivity, refetchStopped, refetchWaiting]);

  // 任务创建/完成时间映射
  const timeMap = useMemo(() => {
    const map = new Map<string, { createdAt: number; finishedAt: number }>();
    const events = activityResult.data?.events ?? [];
    events.forEach((event) => {
      const current = map.get(event.gid) ?? { createdAt: 0, finishedAt: 0 };
      if (event.action === 'add') {
        current.createdAt = current.createdAt
          ? Math.min(current.createdAt, event.createTime)
          : event.createTime;
      }
      if (event.action === 'complete') {
        current.finishedAt = current.finishedAt
          ? Math.max(current.finishedAt, event.createTime)
          : event.createTime;
      }
      map.set(event.gid, current);
    });
    return map;
  }, [activityResult.data?.events]);

  // 合并接口快照
  const snapshotTasks = useMemo(() => {
    const merged = [
      ...(activeResult.data ?? []),
      ...(waitingResult.data ?? []),
      ...(stoppedResult.data ?? []),
    ];
    return merged.map(fromTaskInfo);
  }, [activeResult.data, waitingResult.data, stoppedResult.data]);

  // 最终任务视图
  const tasks = useMemo<DownloadTaskView[]>(() => {
    const source = receivedEvent ? monitorTasks : snapshotTasks;
    return source.map((task) => {
      const time = timeMap.get(task.gid);
      return toTaskView(task, time?.createdAt ?? 0, time?.finishedAt ?? 0);
    });
  }, [receivedEvent, monitorTasks, snapshotTasks, timeMap]);

  // 批次聚合后的顶层行
  const groupedTasks = useMemo(() => groupDownloadTasks(tasks), [tasks]);

  // 错误文案
  const errorMessage = snapshotError
    ? (snapshotError as Error).message || t("Failed to load downloads")
    : !engineOnline
      ? t("Download engine is not connected; check the engine status and try again")
      : '';

  // 重新拉取接口快照
  const retry = useCallback(() => {
    setReceivedEvent(false);
    setSnapshotReady(false);
    setEngineOnline(true);
    void refetchActive({ data: { keys: TASK_KEYS } });
    void refetchWaiting({ data: { keys: TASK_KEYS } });
    void refetchStopped({ data: { keys: TASK_KEYS } });
  }, [refetchActive, refetchStopped, refetchWaiting]);

  // 加载中：未收到监控事件且快照未完成
  const isLoading = !receivedEvent && !snapshotReady && !errorMessage;

  return {
    tasks,
    groupedTasks,
    isLoading,
    error: errorMessage,
    offline: !engineOnline,
    retry,
  };
};
