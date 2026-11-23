// info 应用启动器：封装 pnpm start:debug 的非阻塞拉起、ready.json 就绪探测与进程树收尾
import { spawn, execSync, type ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

// info 调试就绪标记目录（与 src/main/utils/debugReady.ts 约定一致）
const READY_DIR = path.resolve(process.cwd(), 'node_modules/.cache/yuna-debug');
// info 主窗口会话 ready 文件（start:debug）
const READY_FILE = path.join(READY_DIR, 'ready.json');
// info IDE 专属会话 ready 文件（start:debug:ide；YUNA_DEBUG_STARTUP=ide 时写此名，两类会话并行互不覆盖）
const READY_FILE_IDE = path.join(READY_DIR, 'ready-ide.json');

// info 就绪信息结构
interface ReadyInfo {
  pid: number;
  cdpPort: number;
  inspectPort: number;
  servePort: number;
  startedAt: string;
}

// info 会话模式（决定探测哪个 ready 文件与清理哪个标记）
type DebugMode = 'main' | 'ide';

// info 读取当前模式的 ready 文件（不存在返回 null）
function readReadyFile(readyFile: string): ReadyInfo | null {
  try {
    return JSON.parse(fs.readFileSync(readyFile, 'utf-8')) as ReadyInfo;
  } catch {
    return null;
  }
}

// info 启动器：持有子进程引用，支持 attach 模式（不拉起新实例）
export class AppLauncher {
  private child: ChildProcess | null = null;

  // info 当前会话模式（决定探测/清理哪个 ready 文件；缺省主窗口会话）
  private mode: DebugMode = 'main';

  // info 本次调试会话的日志文件路径（供超时诊断提示）
  private lastLogPath = '';

  // info 当前模式的 ready 文件路径
  private readyFile(): string {
    return this.mode === 'ide' ? READY_FILE_IDE : READY_FILE;
  }

  // info 清除残留就绪标记，避免旧 pid/端口误导本次就绪判定
  clearStaleReady(): void {
    try {
      fs.rmSync(this.readyFile(), { force: true });
    } catch {
      // 清理失败不阻塞启动
    }
  }

  // info 清理上次运行遗留的调试实例：
  // info 1) ready.json 记录的上一个主进程仍存活则按树结束
  // info 2) 按命令行特征与调试专用端口清扫残留链路（仅命中调试实例，不影响正常使用的应用）
  async cleanupStaleInstances(): Promise<void> {
    const readyFile = this.readyFile();
    let old: ReadyInfo | null = null;
    try {
      old = JSON.parse(fs.readFileSync(readyFile, 'utf-8')) as ReadyInfo;
    } catch {
      // 无残留标记
    }
    if (old?.pid && this.isAlive(old.pid)) {
      try {
        execSync(`taskkill /pid ${old.pid} /T /F`, { stdio: 'ignore' });
      } catch {
        // 进程可能已自行退出
      }
    }
    try {
      // info 通过独立 ps1 清扫残留链路（内联命令跨 shell 转义不可靠）
      execSync(
        `powershell -NoProfile -ExecutionPolicy Bypass -File "${path.join(process.cwd(), 'scripts/e2e-browser/harness/cleanup-debug.ps1')}"`,
        { stdio: 'ignore', timeout: 30000 },
      );
    } catch {
      // 无残留或扫描失败不阻塞启动
    }
    // info 清除残留就绪标记，避免旧 pid/端口误导本次就绪判定
    this.clearStaleReady();
    // info 清理后短暂等待句柄释放（output-debug.txt 重定向依赖文件未被占用）
    return new Promise((r) => setTimeout(r, 1500));
  }

  // info 非阻塞拉起主窗口调试会话（start:debug）
  // info extraEnv 用于按用例隔离 userData/开关（优先于 package.json 脚本内联变量）
  async startDebug(extraEnv?: NodeJS.ProcessEnv): Promise<void> {
    return this.startDebugWithScriptName('start:debug', 'main', extraEnv);
  }

  // info 非阻塞拉起 IDE 专属调试会话（start:debug:ide；YUNA_DEBUG_STARTUP=ide，ready-ide.json）
  async startDebugIde(extraEnv?: NodeJS.ProcessEnv): Promise<void> {
    return this.startDebugWithScriptName('start:debug:ide', 'ide', extraEnv);
  }

  // info 按脚本名非阻塞拉起调试会话：动态解析脚本里的 KEY=VALUE 环境变量，
  // info 日志重定向到带时间戳的独立文件，从源头规避 output-debug.txt 被残留进程锁定导致的重定向失败秒退问题
  async startDebugWithScriptName(
    scriptName: string,
    mode: DebugMode,
    extraEnv?: NodeJS.ProcessEnv,
  ): Promise<void> {
    this.mode = mode;
    await this.cleanupStaleInstances();

    // info 动态解析调试脚本里的 KEY=VALUE 环境变量，避免脚本变更后硬编码漂移
    const pkg = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf-8'),
    ) as { scripts?: Record<string, string> };
    const debugScript = pkg.scripts?.[scriptName] ?? '';
    const envOverrides: NodeJS.ProcessEnv = {};
    for (const m of debugScript.matchAll(/([A-Z][A-Z0-9_]+)=([^\s>]+)/g)) {
      envOverrides[m[1]] = m[2];
    }
    if (!envOverrides.YUNA_DEBUG_CDP_PORT) {
      throw new Error(`未能从 package.json 解析 ${scriptName} 环境变量`);
    }

    // info 建立本次独立日志文件
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    fs.mkdirSync(READY_DIR, { recursive: true });
    this.lastLogPath = `${READY_DIR}/e2e-debug-${scriptName.replace(/[^a-z0-9]/gi, '-')}-${stamp}.log`;
    const outFd = fs.openSync(this.lastLogPath, 'w');

    this.child = spawn('pnpm', ['exec', 'vite'], {
      cwd: process.cwd(),
      shell: true,
      detached: false,
      stdio: ['ignore', outFd, outFd],
      env: { ...process.env, ...envOverrides, ...extraEnv },
    });
    this.child.on('error', () => {
      // 错误在等待 ready 阶段统一超时暴露
    });
  }

  // info 等待 ready.json 出现且 pid 连续稳定（约 5 秒），规避主进程连续双重启窗口期
  // info 稳定后还需通过活性 + HTTP 双校验，防止 stale ready.json 误报就绪
  // info 冷启动含 vite 全量构建可能超过 4 分钟，默认上限取 7 分钟
  async waitReady(timeoutMs = 420000): Promise<ReadyInfo> {
    const deadline = Date.now() + timeoutMs;
    const readyFile = this.readyFile();
    let info: ReadyInfo | null = null;
    let stableCount = 0;
    let lastPid = -1;

    while (Date.now() < deadline) {
      const cur = readReadyFile(readyFile);
      if (cur && cur.servePort && cur.cdpPort) {
        info = cur;
        if (cur.pid === lastPid) {
          stableCount += 1;
          // info 约 5 秒不变（10 × 500ms）才视为重启结束
          if (stableCount >= 10) {
            // info 活性 + HTTP 双校验：pid 必须存活且 nodeServer 可响应，
            // info 避免读入被硬杀实例遗留的过期标记（进程已死端口即失效）
            const healthy = this.isAlive(cur.pid) && (await this.probeServePort(cur.servePort));
            if (healthy) return info;
            // info 校验失败视为过期标记：清除后按无文件逻辑重新等待
            this.clearStaleReady();
            stableCount = 0;
            lastPid = -1;
          }
        } else {
          stableCount = 0;
          lastPid = cur.pid;
        }
      } else {
        // info 重启窗口期文件会短暂消失，重新计数
        stableCount = 0;
        lastPid = -1;
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error(`等待 ready.json 就绪超时（${timeoutMs}ms），请检查日志 ${this.lastLogPath}`);
  }

  // info 探测 nodeServer 是否可响应（ready.json 的 servePort 可能是残留实例的过期端口）
  private async probeServePort(servePort: number, attempts = 10): Promise<boolean> {
    for (let i = 0; i < attempts; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${servePort}/api/edge/electron/settings/query`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
          signal: AbortSignal.timeout(4000),
        });
        if (res.ok) return true;
      } catch {
        // 连接失败继续重试
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    return false;
  }

  // info 校验主进程仍存活（tasklist 探测 pid）
  isAlive(pid: number): boolean {
    try {
      const out = execSync(`tasklist /FI "PID eq ${pid}" /NH`, { encoding: 'utf-8' });
      return String(out).includes(String(pid));
    } catch {
      return false;
    }
  }

  // info 结束由本启动器拉起的调试会话进程树（vite 退出钩子会关闭 Electron 并删除 ready.json）
  async stop(): Promise<void> {
    if (this.child?.pid) {
      try {
        if (process.platform === 'win32') {
          execSync(`taskkill /pid ${this.child.pid} /T /F`, { stdio: 'ignore' });
        } else {
          this.child.kill('SIGTERM');
        }
      } catch {
        // 进程可能已自行退出
      }
      this.child = null;
    }
    // info 收尾后再清扫一次残留链路，防止游离孙进程（如 electronmon/vite 守护）继续占用调试端口
    await this.cleanupStaleInstances();
  }
}
