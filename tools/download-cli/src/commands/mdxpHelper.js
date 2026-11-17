// MDXP 状态转旧版展示状态
const STATUS_TO_LEGACY = {
  queued: 'waiting',
  fetching_metadata: 'active',
  downloading: 'active',
  finalizing: 'active',
  seeding: 'active',
  paused: 'paused',
  completed: 'complete',
  error: 'error',
};

// 旧版状态转 MDXP 查询状态
export function toMdxpQueryStatus(status) {
  if (status === 'active') return 'downloading';
  if (status === 'waiting') return 'paused';
  if (status === 'stopped') return 'completed';
  return 'all';
}

// 将 MDXP 任务映射为旧版表格结构
export function toLegacyTask(task) {
  return {
    gid: String(task?.id ?? ''),
    status: STATUS_TO_LEGACY[task?.status] ?? String(task?.status ?? ''),
    totalLength: Number(task?.bytesTotal ?? 0),
    completedLength: Number(task?.bytesDone ?? 0),
    downloadSpeed: Number(task?.speedBps ?? 0),
    uploadSpeed: 0,
    name: String(task?.name ?? ''),
    errorMessage: task?.error ?? '',
    errorCode: task?.errorCode ?? '',
    files: [],
  };
}

// 通过 MDXP 拉取任务
export async function fetchMdxpTasks(client, status = 'all') {
  const result = await client.call('task/list', {
    status: toMdxpQueryStatus(status),
    limit: 1000,
  });
  const tasks = Array.isArray(result?.tasks) ? result.tasks : [];
  return tasks.map(toLegacyTask);
}
