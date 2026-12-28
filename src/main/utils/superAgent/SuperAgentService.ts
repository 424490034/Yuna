/**
 * Super Agent 外部模块加载器与子进程守护。
 *
 * 负责模块选择/校验、配置持久化、子进程启动、随机端口、健康探测与停止。
 * 仅在配置了有效模块后才会启动后端；所有状态都通过快照提供给窗口 UI。
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import { app } from 'electron';
import { StoreStorageKey } from '../../consts';
import { store } from '../nodeServer/io';
import { aiLogger } from '../logger';
import { isYunaQuitInProgress } from '../routerWin/ide/yunaQuitState';
import { lastOsaKeyEnv, syncOsaConfigFromIde } from '../osa/serverHost/osaConfigBridge';
import { newIdeBridgeToken } from '../nodeServer/server/ideAsync/osaIdeBridge';
import {
  type ResolvedSuperAgentModule,
  type SuperAgentFaultCode,
  type SuperAgentModuleSelection,
  type SuperAgentModuleSummary,
  type SuperAgentSnapshot,
} from '../../../shared/superAgent/contracts';
import type { SuperAgentConfigStore } from './SuperAgentConfigStore';
import type { SuperAgentTrustedPublicKeys } from './moduleSignature';
import { resolveSuperAgentModule } from './SuperAgentModuleResolver';

// Super Agent 数据目录
export function osaDataDir(): string {
  return path.join(app.getPath('userData'), 'osa');
}

// 端口探测
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => (port > 0 ? resolve(port) : reject(new Error('no port'))));
    });
  });
}

// 等待端口可连
function waitPort(port: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    const attempt = (): void => {
      if (Date.now() > deadline) {
        resolve(false);
        return;
      }
      const socket = net.connect({ port, host: '127.0.0.1' });
      socket.once('connect', () => {
        socket.destroy();
        resolve(true);
      });
      socket.once('error', () => {
        socket.destroy();
        setTimeout(attempt, 300);
      });
    };
    attempt();
  });
}

// nodeServer 端口
function nodeServerPort(): number {
  return Number(store.get(StoreStorageKey.LocalServePort)) || 0;
}

// 探测 Python 解释器
async function resolveOsaPython(): Promise<string | undefined> {
  if (process.env.OSA_PYTHON) {
    return process.env.OSA_PYTHON;
  }
  const tryWhere = (name: string): Promise<string | undefined> =>
    new Promise((resolve) => {
      execFile('where.exe', [name], { windowsHide: true, timeout: 5000 }, (error, stdout) => {
        if (error || !stdout) {
          resolve(undefined);
          return;
        }
        const first = stdout.split(/\r?\n/).find((line) => line.trim().length > 0);
        resolve(first && !/windowsapps/i.test(first) ? first.trim() : undefined);
      });
    });
  for (const name of ['python3.exe', 'python.exe', 'py.exe']) {
    const hit = await tryWhere(name);
    if (hit) {
      return hit;
    }
  }
  return undefined;
}

// 服务依赖
export interface SuperAgentServiceDeps {
  configStore: SuperAgentConfigStore;
  trustedPublicKeys: SuperAgentTrustedPublicKeys;
  resolveModule?: typeof resolveSuperAgentModule;
  dataDir?: string;
}

// 加载器服务
export class SuperAgentService {
  private readonly configStore: SuperAgentConfigStore;
  private readonly trustedPublicKeys: SuperAgentTrustedPublicKeys;
  private readonly resolveModule: typeof resolveSuperAgentModule;
  private readonly dataDir: string;
  private child: ChildProcess | null = null;
  private port: number | null = null;
  private hostToken: string | null = null;
  private stopping = false;
  private disposed = false;
  private initPromise: Promise<void> | null = null;
  private mutationChain: Promise<void> = Promise.resolve();
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private crashCount = 0;
  private startedAt: number | null = null;
  private lastResolvedModule: ResolvedSuperAgentModule | null = null;
  private snapshot: SuperAgentSnapshot = {
    revision: 0,
    updatedAt: new Date().toISOString(),
    managerState: 'unconfigured',
    configured: false,
    module: null,
    userMessage: null,
    canSelectModule: true,
    port: null,
  };

  constructor(deps: SuperAgentServiceDeps) {
    this.configStore = deps.configStore;
    this.trustedPublicKeys = deps.trustedPublicKeys;
    this.resolveModule = deps.resolveModule ?? resolveSuperAgentModule;
    this.dataDir = deps.dataDir ?? osaDataDir();
  }

  // 读取最新快照
  getSnapshot(): SuperAgentSnapshot {
    return this.snapshot;
  }

  // 读取当前监听端口
  getPort(): number | null {
    return this.child && this.port ? this.port : null;
  }

  // 读取本轮启动使用的宿主令牌
  getHostToken(): string | null {
    return this.hostToken;
  }

  // 更新快照
  private update(patch: Partial<SuperAgentSnapshot>): void {
    const configured = patch.configured ?? this.snapshot.configured;
    this.snapshot = {
      ...this.snapshot,
      ...patch,
      configured,
      revision: this.snapshot.revision + 1,
      updatedAt: new Date().toISOString(),
    };
  }

  // 设置失败状态
  private fail(code: SuperAgentFaultCode, message = 'Super Agent 后端不可用。'): void {
    this.update({ managerState: 'failed', userMessage: message, port: null });
    aiLogger.warn(`[super-agent-loader] ${code}`);
  }

  // 初始化：只有已保存的模块配置才启动
  initialize(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.runInitialize();
    }
    return this.initPromise;
  }

  private async runInitialize(): Promise<void> {
    if (this.disposed) {
      return;
    }
    const loaded = await this.configStore.load();
    if (!loaded.config.activeModule) {
      this.update({ managerState: 'unconfigured', configured: false, module: null, port: null });
      return;
    }
    await this.startSelection(loaded.config.activeModule.selection);
  }

  // 选择模块文件夹：校验成功并启动后才写入配置
  selectModule(selection: SuperAgentModuleSelection): Promise<SuperAgentSnapshot> {
    return this.enqueue(async () => {
      if (this.disposed) {
        return this.snapshot;
      }
      await this.stopChild();
      this.update({ managerState: 'validating', userMessage: null, port: null });
      const resolved = await this.resolveModule({
        selection,
        trustedPublicKeys: this.trustedPublicKeys,
      });
      if (!resolved.ok) {
        this.fail(resolved.fault.code, 'Super Agent 模块校验失败，请重新选择有效模块。');
        return this.snapshot;
      }
      const saved = await this.configStore.saveActiveModule(selection);
      if (!saved.ok) {
        this.fail(saved.fault.code, 'Super Agent 模块配置保存失败。');
        return this.snapshot;
      }
      await this.launchResolved(resolved.value);
      return this.snapshot;
    });
  }

  // 按已保存配置启动
  start(): Promise<SuperAgentSnapshot> {
    return this.enqueue(async () => {
      if (this.disposed) {
        return this.snapshot;
      }
      const loaded = await this.configStore.load();
      if (!loaded.config.activeModule) {
        this.update({ managerState: 'unconfigured', userMessage: '尚未选择 Super Agent 模块。' });
        return this.snapshot;
      }
      await this.startSelection(loaded.config.activeModule.selection);
      return this.snapshot;
    });
  }

  // 清除模块并停止后端
  clearModule(): Promise<SuperAgentSnapshot> {
    return this.enqueue(async () => {
      await this.stopChild();
      const cleared = await this.configStore.clearActiveModule();
      if (!cleared.ok) {
        this.fail(cleared.fault.code, 'Super Agent 模块配置清除失败。');
        return this.snapshot;
      }
      this.lastResolvedModule = null;
      this.update({
        managerState: 'unconfigured',
        configured: false,
        module: null,
        userMessage: null,
        port: null,
      });
      return this.snapshot;
    });
  }

  // 代理与启动任务用：未配置时返回 null，不启动任意二进制
  async ensureStarted(): Promise<number | null> {
    if (this.getPort()) {
      return this.port;
    }
    if (!this.snapshot.configured) {
      return null;
    }
    const snapshot = await this.start();
    return snapshot.managerState === 'ready' ? this.getPort() : null;
  }

  // 执行一次已校验选择的启动
  private async startSelection(selection: SuperAgentModuleSelection): Promise<void> {
    const resolved = await this.resolveModule({
      selection,
      trustedPublicKeys: this.trustedPublicKeys,
    });
    if (!resolved.ok) {
      this.fail(resolved.fault.code, 'Super Agent 模块校验失败，请重新选择有效模块。');
      return;
    }
    await this.launchResolved(resolved.value);
  }

  // 启动已通过校验的模块
  private async launchResolved(resolved: ResolvedSuperAgentModule): Promise<void> {
    await this.stopChild();
    this.lastResolvedModule = resolved;
    const summary: SuperAgentModuleSummary = {
      moduleId: resolved.manifest.moduleId,
      moduleVersion: resolved.manifest.moduleVersion,
      platform: resolved.manifest.platform,
      arch: resolved.manifest.arch,
    };
    this.update({
      managerState: 'starting',
      configured: true,
      module: summary,
      userMessage: null,
      port: null,
    });
    try {
      await syncOsaConfigFromIde(this.dataDir);
    } catch {
      // 配置桥失败不阻塞启动
    }
    // 常驻子进程沿用用户选择的模块目录，不能继承安装目录的工作目录而阻塞升级
    const port = await freePort();
    const hostToken = randomBytes(24).toString('hex');
    this.hostToken = hostToken;
    const runtimeDir = path.join(this.dataDir, 'runtime');
    const osaPython = await resolveOsaPython();
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      OSA_ROOT: this.dataDir,
      OSA_CONFIG: 'config.yaml',
      OSA_DATA_DIR: this.dataDir,
      OSA_RUNTIME_DIR: runtimeDir,
      OSA_DESKTOP: '1',
      OSA_IDE_BRIDGE_URL: `http://127.0.0.1:${nodeServerPort()}/osa-bridge`,
      OSA_IDE_BRIDGE_TOKEN: newIdeBridgeToken(),
      SUPER_AGENT_HOST_TOKEN: hostToken,
      ...(osaPython ? { OSA_PYTHON: osaPython } : {}),
      ...lastOsaKeyEnv(),
    };
    const child = spawn(
      resolved.entrypointPath,
      ['--host', '127.0.0.1', '--port', String(port)],
      { env, cwd: resolved.moduleRoot, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    this.child = child;
    this.port = port;
    this.startedAt = Date.now();
    child.once('error', (error) => {
      aiLogger.error(`[super-agent-host] spawn 失败：${error.message}`);
    });
    child.stdout?.on('data', (chunk: Buffer) => aiLogger.info(`[super-agent] ${chunk.toString('utf8').trimEnd()}`));
    child.stderr?.on('data', (chunk: Buffer) => aiLogger.warn(`[super-agent] ${chunk.toString('utf8').trimEnd()}`));
    child.once('exit', (code) => {
    if (this.child === child) {
        this.child = null;
        this.port = null;
        this.hostToken = null;
      }
      if (this.stopping || this.disposed || isYunaQuitInProgress()) {
        return;
      }
      const healthy = this.startedAt !== null && Date.now() - this.startedAt > 60_000;
      this.crashCount = healthy ? 0 : this.crashCount + 1;
      this.fail('process_exited', 'Super Agent 后端已退出。');
      if (this.crashCount < 5 && !this.restartTimer) {
        this.restartTimer = setTimeout(() => {
          this.restartTimer = null;
          void this.start();
        }, 2_000 * 2 ** Math.min(this.crashCount, 4));
      }
      aiLogger.warn(`[super-agent-host] 退出 code=${code} crash=${this.crashCount}`);
    });
    const ready = await waitPort(port, 20_000);
    if (!ready) {
      child.kill();
      this.child = null;
      this.port = null;
      this.fail('process_start_timeout', 'Super Agent 后端启动超时。');
      return;
    }
    this.update({ managerState: 'ready', port });
  }

  // 停止子进程
  private async stopChild(): Promise<void> {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    const child = this.child;
    if (!child) {
      return;
    }
    this.stopping = true;
    this.child = null;
    this.port = null;
    this.hostToken = null;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // 已退出
        }
      }, 3_000);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
      try {
        child.kill();
      } catch {
        clearTimeout(timer);
        resolve();
      }
    });
    this.stopping = false;
  }

  // 停止并释放
  async shutdown(): Promise<void> {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    await this.stopChild();
    this.update({ managerState: 'stopping', port: null });
  }

  // 仅停止当前运行实例，保留模块配置以便再次启动（导入设置重启等场景）
  async stopRunning(): Promise<void> {
    await this.stopChild();
    if (this.snapshot.configured) {
      this.update({ managerState: 'stopped', port: null });
    }
  }

  // 串行执行修改操作
  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.mutationChain.then(task, task);
    this.mutationChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}
