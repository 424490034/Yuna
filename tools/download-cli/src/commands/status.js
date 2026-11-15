import { ROUTES } from '../constants.js';

// 查询一个或多个任务详情
export async function runStatus(context) {
  const results = [];
  for (const gid of context.positionals) {
    const data = context.mdxpClient
      ? await context.mdxpClient.call('task/get', { taskId: gid })
      : await context.client.post(ROUTES.status, { gid });
    results.push(data);
  }

  const payload = results.length === 1 ? results[0] : results;
  context.write(`${JSON.stringify(payload, null, 2)}\n`);
  return results;
}
