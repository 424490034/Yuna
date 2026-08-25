import { app, utilityProcess } from 'electron';
import path from 'path';
import * as fsPromises from 'node:fs/promises';
import { existsSync } from 'fs';
import WebSocket from 'ws';
import { getOpenClawDir, getOpenClawEntryPath } from '../utils/paths';
import { getUvMirrorEnv } from '../utils/uv-env';
import { isPythonReady, setupManagedPython } from '../utils/uv-setup';
import { logger } from '../utils/logger';
import { prependPathEntry } from '../utils/env-path';

export function warmupManagedPythonReadiness(): void {
  void isPythonReady()
    .then((pythonReady) => {
      if (!pythonReady) {
        logger.info(
          'Python environment missing or incomplete, attempting background repair...',
        );
        void setupManagedPython().catch((err) => {
          logger.error('Background Python repair failed:', err);
        });
      }
    })
    .catch((err) => {
      logger.error('Failed to check Python environment:', err);
    });
}

export async function terminateOwnedGatewayProcess(
  child: Electron.UtilityProcess,
): Promise<void> {
  const terminateWindowsProcessTree = async (pid: number): Promise<void> => {
    const cp = await import('child_process');
    await new Promise<void>((resolve) => {
      cp.exec(
        `taskkill /F /PID ${pid} /T`,
        { timeout: 5000, windowsHide: true },
        () => resolve(),
      );
    });
  };

  await new Promise<void>((resolve) => {
    let exited = false;

    // Register a single exit listener before any kill attempt to avoid
    // the race where exit fires between two separate `once('exit')` calls.
    child.once('exit', () => {
      exited = true;
      clearTimeout(timeout);
      resolve();
    });

    const pid = child.pid;
    logger.info(`Sending kill to Gateway process (pid=${pid ?? 'unknown'})`);

    if (process.platform === 'win32' && pid) {
      void terminateWindowsProcessTree(pid).catch((err) => {
        logger.warn(
          `Windows process-tree kill failed for Gateway pid=${pid}:`,
          err,
        );
      });
    } else {
      try {
        child.kill();
      } catch {
        // ignore if already exited
      }
    }

    const timeout = setTimeout(() => {
      if (!exited) {
        logger.warn(
          `Gateway did not exit in time, force-killing (pid=${pid ?? 'unknown'})`,
        );
        if (pid) {
          if (process.platform === 'win32') {
            void terminateWindowsProcessTree(pid).catch((err) => {
              logger.warn(
                `Forced Windows process-tree kill failed for Gateway pid=${pid}:`,
                err,
              );
            });
          } else {
            try {
              process.kill(pid, 'SIGKILL');
            } catch {
              // ignore
            }
          }
        }
      }
      resolve();
    }, 5000);
  });
}

export async function unloadLaunchctlGatewayService(): Promise<void> {
  if (process.platform !== 'darwin') return;

  try {
    const uid = process.getuid?.();
    if (uid === undefined) return;

    const launchdLabel = 'ai.openclaw.gateway';
    const serviceTarget = `gui/${uid}/${launchdLabel}`;
    const cp = await import('child_process');
    const os = await import('os');

    const loaded = await new Promise<boolean>((resolve) => {
      cp.exec(`launchctl print ${serviceTarget}`, { timeout: 5000 }, (err) => {
        resolve(!err);
      });
    });

    if (!loaded) return;

    logger.info(
      `Unloading launchctl service ${serviceTarget} to prevent auto-respawn`,
    );
    await new Promise<void>((resolve) => {
      cp.exec(
        `launchctl bootout ${serviceTarget}`,
        { timeout: 10000 },
        (err) => {
          if (err) {
            logger.warn(`Failed to bootout launchctl service: ${err.message}`);
          } else {
            logger.info('Successfully unloaded launchctl gateway service');
          }
          resolve();
        },
      );
    });

    await new Promise((resolve) => setTimeout(resolve, 2000));

    try {
      const plistPath = path.join(
        os.homedir(),
        'Library',
        'LaunchAgents',
        `${launchdLabel}.plist`,
      );
      await fsPromises.access(plistPath);
      await fsPromises.unlink(plistPath);
      logger.info(
        `Removed legacy launchd plist to prevent reload on next login: ${plistPath}`,
      );
    } catch {
      // File doesn't exist or can't be removed -- not fatal
    }
  } catch (err) {
    logger.warn('Error while unloading launchctl gateway service:', err);
  }
}

export async function waitForPortFree(
  port: number,
  timeoutMs = 30000,
  options?: { throwOnTimeout?: boolean },
): Promise<void> {
  const net = await import('net');
  const start = Date.now();
  const pollInterval = 500;
  let logged = false;

  while (Date.now() - start < timeoutMs) {
    const available = await new Promise<boolean>((resolve) => {
      const server = net.createServer();
      server.once('error', () => resolve(false));
      server.once('listening', () => {
        server.close(() => resolve(true));
      });
      server.listen(port, '127.0.0.1');
    });

    if (available) {
      const elapsed = Date.now() - start;
      if (elapsed > pollInterval) {
        logger.info(`Port ${port} became available after ${elapsed}ms`);
      }
      return;
    }

    if (!logged) {
      logger.info(
        `Waiting for port ${port} to become available (Windows TCP TIME_WAIT)...`,
      );
      logged = true;
    }
    await new Promise((resolve) => setTimeout(resolve, pollInterval));
  }

  // info 启动路径（throwOnTimeout）超时必须抛错：端口被占时继续 spawn 会 EADDRINUSE 崩溃，
  // 抛错后由启动编排的 transient 错误重试机制受控处理
  if (options?.throwOnTimeout) {
    throw new Error(`Port ${port} still occupied after ${timeoutMs}ms`);
  }
  logger.warn(
    `Port ${port} still occupied after ${timeoutMs}ms, proceeding anyway`,
  );
}

async function getListeningProcessIds(port: number): Promise<string[]> {
  const cmd =
    process.platform === 'win32'
      ? `netstat -ano | findstr :${port}`
      : `lsof -i :${port} -sTCP:LISTEN -t`;

  const cp = await import('child_process');
  const { stdout } = await new Promise<{ stdout: string }>((resolve) => {
    cp.exec(cmd, { timeout: 5000, windowsHide: true }, (err, stdout) => {
      if (err) {
        resolve({ stdout: '' });
      } else {
        resolve({ stdout });
      }
    });
  });

  if (!stdout.trim()) {
    return [];
  }

  if (process.platform === 'win32') {
    const pids: string[] = [];
    for (const line of stdout.trim().split(/\r?\n/)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 5 && parts[3] === 'LISTENING') {
        pids.push(parts[4]);
      }
    }
    return [...new Set(pids)];
  }

  return [
    ...new Set(
      stdout
        .trim()
        .split(/\r?\n/)
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  ];
}

async function terminateOrphanedProcessIds(
  port: number,
  pids: string[],
): Promise<void> {
  // Windows 上 Gateway 通过 Electron UtilityProcess.fork 启动
  // 子进程命令行显示为 electron.exe --type=utility ...
  // 不包含 openclaw/gateway 关键字,因此不能依赖命令行检测
  // 端口本身就是最可靠的进程身份标识
  logger.info(
    `Found orphaned process listening on port ${port} (PIDs: ${pids.join(', ')}), attempting to kill...`,
  );

  if (process.platform === 'darwin') {
    await unloadLaunchctlGatewayService();
  }

  for (const pid of pids) {
    try {
      if (process.platform === 'win32') {
        const cp = await import('child_process');
        await new Promise<void>((resolve) => {
          cp.exec(
            `taskkill /F /PID ${pid} /T`,
            { timeout: 5000, windowsHide: true },
            () => resolve(),
          );
        });
      } else {
        process.kill(parseInt(pid, 10), 'SIGTERM');
      }
    } catch {
      // Ignore processes that have already exited.
    }
  }

  await new Promise((resolve) =>
    setTimeout(resolve, process.platform === 'win32' ? 2000 : 3000),
  );

  if (process.platform !== 'win32') {
    for (const pid of pids) {
      try {
        process.kill(parseInt(pid, 10), 0);
        process.kill(parseInt(pid, 10), 'SIGKILL');
      } catch {
        // Already exited.
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

export async function findExistingGatewayProcess(options: {
  port: number;
  /** info 当前自有 Gateway 进程 pid，端口被该 pid 占用时视为非孤儿，避免误杀刚启动的进程 */
  ownedPid?: number;
}): Promise<{ port: number; externalToken?: string } | null> {
  const { port, ownedPid } = options;

  // 开发环境：复用已有的健康 Gateway（可能是生产环境启动的）
  // 生产环境：保持原有逻辑，杀掉孤儿进程后启动新的
  const isDev = !app.isPackaged;

  try {
    // 开发环境：先尝试 WebSocket 连接，如果成功则复用
    // info 必须等到 connect.challenge 事件才算健康：socket open 仅代表 TCP 握手成功，
    // Gateway 可能在发出 challenge 前就接受了连接，此时复用会导致后续连接长时间挂起
    if (isDev) {
      const existingGateway = await new Promise<{
        port: number;
        externalToken?: string;
      } | null>((resolve) => {
        const testWs = new WebSocket(`ws://localhost:${port}/ws`);
        const timeout = setTimeout(() => {
          // info 用 terminate（RST）关闭，避免 Windows TIME_WAIT 累积
          testWs.terminate();
          resolve(null);
        }, 2000);

        testWs.on('message', () => {
          // info 收到任意服务端消息（含 connect.challenge）即视为健康
          clearTimeout(timeout);
          testWs.terminate();
          resolve({ port });
        });

        testWs.on('error', () => {
          clearTimeout(timeout);
          resolve(null);
        });
      });

      if (existingGateway) {
        logger.info(
          `[Dev] Found healthy Gateway running on port ${port}, reusing instead of starting new one`,
        );
        return existingGateway;
      }
    }

    // 检查端口占用情况
    try {
      const pids = await getListeningProcessIds(port);
      // info 排除自有进程 pid：重试迭代中刚 spawn 的 Gateway 监听同端口，不是孤儿
      const orphanPids = pids.filter((pid) => parseInt(pid, 10) !== ownedPid);
      if (orphanPids.length > 0) {
        if (isDev) {
          // 开发环境：端口被占用但无法连接，说明是僵死进程，杀掉它
          logger.info(
            `[Dev] Found orphaned process on port ${port} (not responding to WebSocket), terminating...`,
          );
        } else {
          // 生产环境：发现孤儿进程，直接杀掉（与 YuanX 一致）
          logger.info(`Found orphaned process on port ${port}, terminating...`);
        }
        await terminateOrphanedProcessIds(port, orphanPids);
        if (process.platform === 'win32') {
          await waitForPortFree(port, 10000);
        }
        return null;
      }
      // info 端口仅被自有进程占用：直接返回 null 让外层走连接复用路径
      if (pids.length > 0 && ownedPid != null) {
        logger.info(
          `Port ${port} is occupied by our own Gateway process (pid=${ownedPid}), skipping orphan cleanup`,
        );
      }
    } catch (err) {
      logger.warn('Error checking for existing process on port:', err);
    }

    return null;
  } catch {
    return null;
  }
}

export async function runOpenClawDoctorRepair(): Promise<boolean> {
  const openclawDir = getOpenClawDir();
  const entryScript = getOpenClawEntryPath();
  if (!existsSync(entryScript)) {
    logger.error(
      `Cannot run OpenClaw doctor repair: entry script not found at ${entryScript}`,
    );
    return false;
  }

  const platform = process.platform;
  const arch = process.arch;
  const target = `${platform}-${arch}`;
  const binPath = app.isPackaged
    ? path.join(process.resourcesPath, 'bin')
    : path.join(app.getAppPath(), 'resources', 'bin', target);
  const binPathExists = existsSync(binPath);
  const baseProcessEnv = process.env as Record<string, string | undefined>;
  const baseEnvPatched = binPathExists
    ? prependPathEntry(baseProcessEnv, binPath).env
    : baseProcessEnv;

  const uvEnv = await getUvMirrorEnv();
  const doctorArgs = ['doctor', '--fix', '--yes', '--non-interactive'];
  logger.info(
    `Running OpenClaw doctor repair (entry="${entryScript}", args="${doctorArgs.join(' ')}", cwd="${openclawDir}", bundledBin=${binPathExists ? 'yes' : 'no'})`,
  );

  return await new Promise<boolean>((resolve) => {
    const forkEnv: Record<string, string | undefined> = {
      ...baseEnvPatched,
      ...uvEnv,
      OPENCLAW_NO_RESPAWN: '1',
    };

    const child = utilityProcess.fork(entryScript, doctorArgs, {
      cwd: openclawDir,
      stdio: 'pipe',
      env: forkEnv as NodeJS.ProcessEnv,
    });

    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };

    const timeout = setTimeout(() => {
      logger.error('OpenClaw doctor repair timed out after 120000ms');
      try {
        child.kill();
      } catch {
        // ignore
      }
      finish(false);
    }, 120000);

    child.on('error', (err) => {
      clearTimeout(timeout);
      logger.error('Failed to spawn OpenClaw doctor repair process:', err);
      finish(false);
    });

    child.stdout?.on('data', (data) => {
      const raw = data.toString();
      for (const line of raw.split(/\r?\n/)) {
        const normalized = line.trim();
        if (!normalized) continue;
        logger.debug(`[Gateway doctor stdout] ${normalized}`);
      }
    });

    child.stderr?.on('data', (data) => {
      const raw = data.toString();
      for (const line of raw.split(/\r?\n/)) {
        const normalized = line.trim();
        if (!normalized) continue;
        logger.warn(`[Gateway doctor stderr] ${normalized}`);
      }
    });

    child.on('exit', (code: number) => {
      clearTimeout(timeout);
      if (code === 0) {
        logger.info('OpenClaw doctor repair completed successfully');
        finish(true);
        return;
      }
      logger.warn(`OpenClaw doctor repair exited (code=${code})`);
      finish(false);
    });
  });
}
