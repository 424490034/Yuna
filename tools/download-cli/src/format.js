// 将字符串转换为非负数字
function toNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

// 格式化字节数
export function formatBytes(value) {
  const number = toNumber(value);
  if (number <= 0) return '0 B';

  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let size = number;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  const digits = index === 0 ? 0 : size >= 100 ? 0 : size >= 10 ? 1 : 2;
  return `${size.toFixed(digits)} ${units[index]}`;
}

// 格式化速度
export function formatSpeed(value) {
  return `${formatBytes(value)}/s`;
}

// 提取任务显示名称
export function getTaskName(task) {
  const torrentName = task?.bittorrent?.info?.name;
  if (typeof torrentName === 'string' && torrentName.trim()) {
    return torrentName.trim();
  }

  const firstFile = Array.isArray(task?.files) ? task.files[0] : undefined;
  if (typeof firstFile?.path === 'string' && firstFile.path.trim()) {
    const parts = firstFile.path.split(/[\\/]/);
    return parts[parts.length - 1] || firstFile.path;
  }

  const uri = firstFile?.uris?.[0]?.uri;
  if (typeof uri === 'string' && uri) {
    const clean = uri.split('?')[0];
    const parts = clean.split('/');
    return parts[parts.length - 1] || uri;
  }

  return String(task?.gid ?? '');
}

// 计算任务进度百分比
export function getTaskProgress(task) {
  const totalLength = toNumber(task?.totalLength);
  const completedLength = toNumber(task?.completedLength);
  if (totalLength > 0) {
    return Math.max(0, Math.min(100, (completedLength / totalLength) * 100));
  }
  return task?.status === 'complete' ? 100 : 0;
}

// 将任务转换为统计对象
export function toTaskStats(task) {
  return {
    gid: String(task?.gid ?? ''),
    status: String(task?.status ?? ''),
    progress: Math.round(getTaskProgress(task) * 10) / 10,
    totalLength: toNumber(task?.totalLength),
    completedLength: toNumber(task?.completedLength),
    downloadSpeed: toNumber(task?.downloadSpeed),
    uploadSpeed: toNumber(task?.uploadSpeed),
    name: getTaskName(task),
  };
}

// 截断过长文本
function truncate(value, width) {
  if (!Number.isFinite(width) || width <= 0) return value;
  return value.length > width ? `${value.slice(0, Math.max(0, width - 1))}…` : value;
}

// 按宽度填充文本
function pad(value, width) {
  return truncate(String(value), width).padEnd(width, ' ');
}

// 渲染任务表格
export function formatTaskTable(tasks) {
  if (!Array.isArray(tasks) || tasks.length === 0) {
    return '没有任务。\n';
  }

  const rows = tasks.map((task) => {
    const stats = toTaskStats(task);
    return {
      gid: stats.gid,
      status: stats.status,
      progress: `${stats.progress.toFixed(1)}%`,
      speed: formatSpeed(stats.downloadSpeed),
      name: stats.name,
    };
  });

  const headers = {
    gid: 'GID',
    status: '状态',
    progress: '进度',
    speed: '速度',
    name: '名称',
  };

  const widths = {
    gid: Math.min(
      24,
      Math.max(headers.gid.length, ...rows.map((row) => row.gid.length)),
    ),
    status: Math.min(
      10,
      Math.max(headers.status.length, ...rows.map((row) => row.status.length)),
    ),
    progress: Math.min(
      9,
      Math.max(headers.progress.length, ...rows.map((row) => row.progress.length)),
    ),
    speed: Math.min(
      14,
      Math.max(headers.speed.length, ...rows.map((row) => row.speed.length)),
    ),
  };

  const renderRow = (row) =>
    `${pad(row.gid, widths.gid)}  ${pad(row.status, widths.status)}  ${pad(
      row.progress,
      widths.progress,
    )}  ${pad(row.speed, widths.speed)}  ${row.name}\n`;

  let output = renderRow(headers);
  output += `${'-'.repeat(widths.gid)}  ${'-'.repeat(widths.status)}  ${'-'.repeat(
    widths.progress,
  )}  ${'-'.repeat(widths.speed)}  ${'-'.repeat(20)}\n`;
  for (const row of rows) {
    output += renderRow(row);
  }
  return output;
}

// 生成 NDJSON 行
export function formatNdjson(payload) {
  return `${JSON.stringify(payload)}\n`;
}
