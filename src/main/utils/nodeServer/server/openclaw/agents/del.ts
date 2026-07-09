/* eslint-disable no-console */
import { exec } from 'child_process';
import { promisify } from 'util';
import { deleteAgentConfig, removeAgentWorkspaceDirectory } from '../../../../openclaw/utils/agent-config';
import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

const execAsync = promisify(exec);

/**
 * 强制重启 Gateway 进程（用于 Agent 删除后）
 * SIGUSR1 进程内重载不足以断开渠道插件的长连接（如飞书）
 * 唯一可靠的方式是完全杀死 Gateway 进程并重新启动
 */
async function restartGatewayForAgentDeletion(): Promise<void> {
  const manager = getGatewayManager();
  const status = manager.getStatus();
  const pid = status.pid;
  const port = status.port;

  console.log('[agents] 触发 Gateway 强制重启（Agent 删除后）', { pid, port });

  /* 强制杀死 Gateway 进程 */
  if (pid) {
    try {
      if (process.platform === 'win32') {
        await execAsync(`taskkill /F /PID ${pid} /T`);
      } else {
        process.kill(pid, 'SIGTERM');
        /* 等待进程死亡 */
        await new Promise((resolve) => setTimeout(resolve, 500));
        try {
          process.kill(pid, 0);
          process.kill(pid, 'SIGKILL');
        } catch {
          /* 进程已死亡 */
        }
      }
    } catch {
      /* 进程已不存在 */
    }
  } else if (port) {
    /* 如果不知道 PID，强制杀死占用端口的进程 */
    try {
      if (process.platform === 'darwin' || process.platform === 'linux') {
        /* 必须使用 -sTCP:LISTEN，否则 lsof 会返回客户端进程 */
        const { stdout } = await execAsync(`lsof -t -i :${port} -sTCP:LISTEN`);
        const pids = stdout.trim().split('\n').filter(Boolean);
        for (const p of pids) {
          try {
            process.kill(parseInt(p, 10), 'SIGTERM');
          } catch {
            /* 忽略 */
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
        for (const p of pids) {
          try {
            process.kill(parseInt(p, 10), 'SIGKILL');
          } catch {
            /* 忽略 */
          }
        }
      } else if (process.platform === 'win32') {
        /* 查找监听端口的 PID */
        const { stdout } = await execAsync(`netstat -ano | findstr :${port}`);
        const lines = stdout.trim().split('\n');
        const pids = new Set<string>();
        for (const line of lines) {
          const parts = line.trim().split(/\s+/);
          if (
            parts.length >= 5 &&
            parts[1].endsWith(`:${port}`) &&
            parts[3] === 'LISTENING'
          ) {
            pids.add(parts[4]);
          }
        }
        for (const p of pids) {
          try {
            await execAsync(`taskkill /F /PID ${p} /T`);
          } catch {
            /* 忽略 */
          }
        }
      }
    } catch {
      /* 端口可能未绑定或命令失败，忽略 */
    }
  }

  await manager.restart();
  console.log('[agents] Gateway 强制重启完成');
}

/** 删除 Agent（本地配置删除 + Gateway 强制重启 + 清理工作区目录） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const { agentId } = requestBody.body as { agentId?: string };
    if (!agentId) {
      return { success: false, error: '缺少 agentId 参数' };
    }
    const { snapshot, removedEntry } = await deleteAgentConfig(agentId);

    /* 强制重启 Gateway 以确保渠道插件断开长连接 */
    await restartGatewayForAgentDeletion();

    /* 删除工作区目录（在 Gateway 重启后执行，避免进程工作目录问题） */
    await removeAgentWorkspaceDirectory(removedEntry).catch(() => {});
    return { success: true, ...snapshot };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
