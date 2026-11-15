import { ROUTES } from '../constants.js';
import { ExitCode } from '../errors.js';

// 创建批量任务操作命令（暂停/恢复/移除）
function createTaskAction(route, method, label, doneLabel) {
  return async function runTaskAction(context) {
    const gids = context.positionals;
    const results = [];
    let failed = 0;

    for (const gid of gids) {
      try {
        const data = context.mdxpClient
          ? await context.mdxpClient.call(method, { taskId: gid })
          : await context.client.post(route, { gid });
        results.push({ gid, ok: true, result: data });
        if (!context.json) {
          context.write(`${gid}: ${doneLabel}\n`);
        }
      } catch (error) {
        failed += 1;
        results.push({
          gid,
          ok: false,
          code: error?.code,
          error: error?.message ?? String(error),
        });
        if (!context.json) {
          context.writeError(`${gid}: ${label}失败 - ${error?.message ?? error}\n`);
        }
      }
    }

    if (context.json) {
      context.write(
        `${JSON.stringify({ ok: failed === 0, results }, null, 2)}\n`,
      );
    } else if (failed > 0) {
      context.writeError(
        `${label}失败 ${failed} 个，成功 ${gids.length - failed} 个。\n`,
      );
    } else {
      context.write(`${label}完成：${gids.length} 个任务。\n`);
    }

    if (failed > 0) {
      context.setExitCode(ExitCode.SERVER);
    }

    return results;
  };
}

// 暂停任务
export const runPause = createTaskAction(
  ROUTES.pause,
  'task/pause',
  '暂停',
  '已暂停',
);
// 恢复任务
export const runResume = createTaskAction(
  ROUTES.resume,
  'task/resume',
  '恢复',
  '已恢复',
);
// 移除任务
export const runRemove = createTaskAction(
  ROUTES.remove,
  'task/remove',
  '移除',
  '已移除',
);
