import { ROUTES } from '../constants.js';
import { formatTaskTable } from '../format.js';
import { fetchMdxpTasks } from './mdxpHelper.js';

// 各状态对应的列表路由
const LIST_ROUTES = {
  active: ROUTES.activeList,
  waiting: ROUTES.waitingList,
  stopped: ROUTES.stoppedList,
};

// 拉取指定状态的任务列表
export async function fetchTasks(client, status = 'all') {
  const statuses = status === 'all' ? ['active', 'waiting', 'stopped'] : [status];
  const groups = await Promise.all(
    statuses.map(async (name) => {
      const data = await client.post(LIST_ROUTES[name], {});
      return Array.isArray(data) ? data : [];
    }),
  );
  return groups.flat();
}

// 列出下载任务
export async function runList(context) {
  const status = context.options.status ?? 'all';
  const tasks = context.mdxpClient
    ? await fetchMdxpTasks(context.mdxpClient, status)
    : await fetchTasks(context.client, status);

  if (context.json) {
    context.write(`${JSON.stringify(tasks, null, 2)}\n`);
  } else {
    context.write(formatTaskTable(tasks));
  }

  return tasks;
}
