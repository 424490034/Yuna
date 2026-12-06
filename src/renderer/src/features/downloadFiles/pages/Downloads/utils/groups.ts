import { t } from '../../../i18n';
import type { DownloadTaskTone, DownloadTaskView } from '../types';

/**
 * 聚合批次状态
 * @param children 子任务
 * @returns 父行状态
 */
const aggregateStatus = (children: DownloadTaskView[]): string => {
  if (children.some((task) => task.status === 'active')) return 'active';
  if (children.some((task) => task.status === 'waiting')) return 'waiting';
  if (children.some((task) => task.status === 'paused')) return 'paused';
  if (children.some((task) => task.status === 'error')) return 'error';
  if (children.every((task) => task.status === 'complete')) return 'complete';
  return 'removed';
};

/**
 * 状态转色调
 * @param status 父行状态
 * @returns 色调
 */
const toGroupTone = (status: string): DownloadTaskTone => {
  switch (status) {
    case 'active':
      return 'downloading';
    case 'waiting':
      return 'queued';
    case 'paused':
      return 'paused';
    case 'complete':
      return 'completed';
    case 'error':
      return 'error';
    default:
      return 'neutral';
  }
};

/**
 * 构造父行状态文案
 * @param status 父行状态
 * @param completed 已完成数量
 * @param total 子任务总数
 * @returns 状态文案
 */
const buildStatusText = (
  status: string,
  completed: number,
  total: number,
): string => {
  if (status === 'error') {
    return t('Partially failed {0}/{1}', { '0': completed, '1': total });
  }
  if (status === 'complete') {
    return t('Completed {0}/{1}', { '0': completed, '1': total });
  }
  if (status === 'waiting') {
    return t('Waiting {0}/{1}', { '0': completed, '1': total });
  }
  if (status === 'paused') {
    return t('Paused {0}/{1}', { '0': completed, '1': total });
  }
  return t('Downloading {0}/{1}', { '0': completed, '1': total });
};

/**
 * 把同批次子任务聚合为父行
 * @param groupId 批次标识
 * @param children 子任务
 * @returns 父行
 */
const buildGroupRow = (
  groupId: string,
  children: DownloadTaskView[],
): DownloadTaskView => {
  const first = children[0];
  const status = aggregateStatus(children);
  const totalBytes = children.reduce((sum, task) => sum + task.totalBytes, 0);
  const completedBytes = children.reduce(
    (sum, task) => sum + task.completedBytes,
    0,
  );
  const downloadSpeed = children.reduce(
    (sum, task) => sum + task.downloadSpeed,
    0,
  );
  const uploadSpeed = children.reduce((sum, task) => sum + task.uploadSpeed, 0);
  const connections = children.reduce((sum, task) => sum + task.connections, 0);
  const completedCount = children.filter(
    (task) => task.status === 'complete',
  ).length;
  const errorCount = children.filter((task) => task.status === 'error').length;
  const remainingBytes = Math.max(0, totalBytes - completedBytes);
  const createdTimes = children
    .map((task) => task.createdAt)
    .filter((time) => time > 0);

  return {
    ...first,
    id: `group:${groupId}`,
    name: first.group?.title ?? groupId,
    status,
    tone: toGroupTone(status),
    statusText: buildStatusText(status, completedCount, children.length),
    totalBytes,
    completedBytes,
    downloadSpeed,
    uploadSpeed,
    connections,
    etaSeconds:
      downloadSpeed > 0 && remainingBytes > 0
        ? remainingBytes / downloadSpeed
        : null,
    createdAt: createdTimes.length > 0 ? Math.min(...createdTimes) : 0,
    finishedAt:
      status === 'complete'
        ? Math.max(...children.map((task) => task.finishedAt))
        : 0,
    errorMessage:
      children.find((task) => task.errorMessage)?.errorMessage ?? '',
    errorDiagnosis: children.find((task) => task.errorDiagnosis)
      ?.errorDiagnosis,
    filePath: undefined,
    isBitTorrent: false,
    canManageStorage: false,
    uris: [...new Set(children.flatMap((task) => task.uris))],
    infoHash: undefined,
    isSeeding: false,
    group: first.group,
    isGroup: true,
    groupId,
    childCount: children.length,
    completedCount,
    errorCount,
    children,
  };
};

/**
 * 按批次聚合任务
 * @param tasks 子任务
 * @returns 父行与无批次任务
 */
export const groupDownloadTasks = (
  tasks: DownloadTaskView[],
): DownloadTaskView[] => {
  const groups = new Map<string, DownloadTaskView[]>();
  const flat: DownloadTaskView[] = [];
  for (const task of tasks) {
    if (!task.group) {
      flat.push(task);
      continue;
    }
    const list = groups.get(task.group.id) ?? [];
    list.push(task);
    groups.set(task.group.id, list);
  }
  return [
    ...Array.from(groups.entries()).map(([id, children]) =>
      buildGroupRow(id, children),
    ),
    ...flat,
  ];
};

/**
 * 读取任务子任务列表
 * @param task 任务
 * @returns 子任务列表
 */
export const getTaskChildren = (task: DownloadTaskView): DownloadTaskView[] =>
  task.children ?? [];
