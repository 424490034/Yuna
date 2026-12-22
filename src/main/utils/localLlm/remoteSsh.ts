/**
 * 租用实例的 ssh 通道：ssh 程序查找、参数构造（校验主机与端口）、脚本以 stdin 的 bash 执行、
 * 按路由重试、每实例独立 known_hosts、错误分类。除主机与端口外没有任何值进入命令行。
 */
import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { REMOTE_SLUG } from '../../../shared/localLlm/remote';
import type { RentalInfo, RentalDirectory, SshRoute, RunOptions, RunResult, TunnelProc } from '../../../shared/localLlm/remoteSshTypes';

// POSIX 单引号：值里的任何内容都成为一个 shell 词
export function shq(value: string | number): string {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    throw new Error('Not a whole number');
  }
  const s = String(value);
  if (s.includes('\0')) throw new Error('A value with a NUL character cannot be sent to the instance.');
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

// 构建版本 tag
export const TAG_RE = /^b\d{3,7}$/;
// 运行目录 id
export const INSTANCE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
// 模型目录内的文件名
export const FILE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,199}$/;
// sha256
export const SHA256_RE = /^[0-9a-f]{64}$/;

// 校验模型目录名
export function assertSlug(s: string): string {
  if (!REMOTE_SLUG.test(s)) throw new Error(`Not a valid model folder name: ${s.slice(0, 60)}`);
  return s;
}

// 校验构建 tag
export function assertTag(s: string): string {
  if (!TAG_RE.test(s)) throw new Error(`Not a valid llama.cpp build tag: ${s.slice(0, 40)}`);
  return s;
}

// 校验实例 id
export function assertInstanceId(s: string): string {
  if (!INSTANCE_ID_RE.test(s)) throw new Error('Not a valid instance id.');
  return s;
}

// 校验文件名
export function assertFileName(s: string): string {
  if (!FILE_NAME_RE.test(s) || s.endsWith('.part') || s.includes('..')) {
    throw new Error(`Not a valid file name: ${s.slice(0, 80)}`);
  }
  return s;
}

// 校验 sha256
export function assertSha256(s: string): string {
  if (!SHA256_RE.test(s)) throw new Error('Not a sha256 digest.');
  return s;
}

// ssh 失败分类
export class SshError extends Error {
  constructor(
    readonly kind:
      | 'auth'
      | 'hostkey'
      | 'unreachable'
      | 'transport'
      | 'timeout'
      | 'aborted'
      | 'missing-ssh'
      | 'not-running',
    message: string,
    readonly detail = '',
  ) {
    super(message);
    this.name = 'SshError';
  }
}

// 查找 ssh 程序的依赖
export interface FindOptions {
  env?: NodeJS.ProcessEnv;
  exists?: (p: string) => boolean;
  platform?: NodeJS.Platform;
}

// 查找 ssh 程序：PATH 上的 ssh，其次 Windows 自带 OpenSSH 目录
export function findSsh({ env = process.env, exists = existsSync, platform = process.platform }: FindOptions = {}): string {
  const win = platform === 'win32';
  const sep = win ? ';' : ':';
  const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
  const names = win ? ['ssh.exe'] : ['ssh'];
  for (const dir of (env[pathKey] ?? '')
    .split(sep)
    .map((d) => d.trim().replace(/^"|"$/g, ''))
    .filter(Boolean)) {
    for (const n of names) {
      const full = win ? `${dir.replace(/[\\/]+$/, '')}\\${n}` : `${dir.replace(/\/+$/, '')}/${n}`;
      if (exists(full)) return full;
    }
  }
  if (win) {
    const fallback = `${env.SystemRoot ?? env.SYSTEMROOT ?? 'C:\\Windows'}\\System32\\OpenSSH\\ssh.exe`;
    if (exists(fallback)) return fallback;
  }
  throw new SshError('missing-ssh', 'No ssh program was found. On Windows: add OpenSSH Client in the system settings.');
}

// 转正斜杠
const toForward = (p: string): string => p.replace(/\\/g, '/');

// ssh 配置值：含空格时加引号
function optionValue(v: string): string {
  if (v.includes('"')) throw new Error('A quote in an ssh option value is not supported.');
  return /\s/.test(v) ? `"${v}"` : v;
}

// 主机名校验
const HOST_RE = /^[A-Za-z0-9][A-Za-z0-9.:-]{0,252}$/;

// ssh 参数选项
export interface SshArgOptions {
  route: SshRoute;
  // 该实例自己的 known_hosts 文件
  knownHostsFile: string;
  // 本地端口到远端端口的隧道
  tunnel?: { localPort: number; remotePort: number };
  // 远端命令
  command?: string;
}

// 构造 ssh 参数（不含程序名）
export function buildSshArgs({ route, knownHostsFile, tunnel, command }: SshArgOptions): string[] {
  if (!HOST_RE.test(route.host)) throw new Error('The ssh host of this rental does not look like a host name.');
  if (!Number.isInteger(route.port) || route.port < 1 || route.port > 65535) {
    throw new Error('The ssh port of this rental is not valid.');
  }
  const args = [
    '-p',
    String(route.port),
    '-o',
    'ConnectTimeout=15',
    '-o',
    'ServerAliveInterval=15',
    '-o',
    'ServerAliveCountMax=3',
    '-o',
    'LogLevel=ERROR',
    // 实例对本机是新的：首次接受主机密钥，之后再变化会报错
    '-o',
    'StrictHostKeyChecking=accept-new',
    // 绝不交互询问
    '-o',
    'BatchMode=yes',
    '-o',
    `UserKnownHostsFile=${optionValue(toForward(knownHostsFile))}`,
  ];
  if (tunnel) {
    if (!Number.isInteger(tunnel.localPort) || !Number.isInteger(tunnel.remotePort)) {
      throw new Error('Tunnel ports must be whole numbers.');
    }
    args.push('-N', '-T', '-o', 'ExitOnForwardFailure=yes', '-L', `127.0.0.1:${tunnel.localPort}:127.0.0.1:${tunnel.remotePort}`);
  } else {
    args.push('-T');
  }
  args.push(`root@${route.host}`);
  if (command) args.push(command);
  return args;
}

// 远端命令：从 stdin 读脚本的干净 bash
export const REMOTE_COMMAND = 'bash --noprofile --norc -s';

// 脚本框架：bash 按行读管道脚本，主函数之后的内容留给脚本内的 cat/read
export function frameScript(script: string): string {
  return `__rz_main() {\n${script.replace(/\r\n/g, '\n')}\n}\n__rz_main; exit $?\n`;
}

// 把 ssh 的 stderr 翻译成分好类的错误
export function describeSshFailure(stderr: string, title: string): SshError {
  const text = stderr.trim();
  const low = text.toLowerCase();
  const last = text.split(/\r?\n/).filter(Boolean).pop() ?? '';
  if (/host key verification failed|remote host identification has changed|host key for .* has changed/.test(low)) {
    return new SshError(
      'hostkey',
      `${title} has a different ssh host key than before. A rental stopped and started again can come back on another machine. Forget the host key and try again.`,
      last,
    );
  }
  if (low.includes('permission denied')) {
    return new SshError(
      'auth',
      `${title} refused this PC's ssh key. Add your public key in the cloud console keys; a passphrase-protected key works only through ssh-agent.`,
      last,
    );
  }
  if (
    /connection refused|timed out|no route to host|network is unreachable|could not resolve|connection closed|connection reset|kex_exchange_identification|banner exchange|broken pipe/.test(
      low,
    )
  ) {
    return new SshError('unreachable', `${title} does not answer yet. It may still be starting; try again in a minute.`, last);
  }
  return new SshError('transport', last ? `ssh to ${title} failed: ${last}` : `ssh to ${title} failed.`, last);
}

// 执行器类型
export type SpawnFn = (exe: string, args: string[], options: SpawnOptions) => ChildProcess;

// 运行脚本所需的最小接口
export interface ScriptRunner {
  run(rentalId: number, script: string, opts?: RunOptions): Promise<RunResult>;
}

// 输出上限
const MAX_OUTPUT = 2 * 1024 * 1024;
// 单行上限
const MAX_LINE = 64 * 1024;

// 运行器依赖
export interface SshRunnerDeps {
  directory: RentalDirectory;
  // known_hosts 目录
  knownHostsDir: string;
  spawn?: SpawnFn;
  // ssh 程序路径提供者
  sshPath?: () => string;
}

// 路由标识
const routeKey = (r: SshRoute): string => `${r.route}|${r.host}|${r.port}`;

// ssh 运行器
export class SshRunner implements ScriptRunner {
  private exe: string | null = null;
  // 每实例上次成功的路线
  private readonly chosen = new Map<number, string>();
  // 每实例上次失败的路线
  private readonly avoid = new Map<number, string>();

  constructor(private readonly deps: SshRunnerDeps) {}

  // 实例的 known_hosts 文件
  knownHostsFile(rentalId: number): string {
    if (!Number.isSafeInteger(rentalId) || rentalId < 0) throw new Error('Not a rental id.');
    return path.join(this.deps.knownHostsDir, `known_hosts_${rentalId}`);
  }

  // 忘掉实例的主机密钥
  forgetHostKey(rentalId: number): void {
    rmSync(this.knownHostsFile(rentalId), { force: true });
    rmSync(`${this.knownHostsFile(rentalId)}.old`, { force: true });
  }

  // 上次成功的路线
  currentRoute(rentalId: number): string | null {
    return this.chosen.get(rentalId) ?? null;
  }

  // 标记当前路线失败
  routeFailed(rentalId: number): void {
    const cur = this.chosen.get(rentalId);
    if (cur) this.avoid.set(rentalId, cur);
    this.chosen.delete(rentalId);
  }

  // ssh 程序（懒查找）
  private program(): string {
    if (!this.exe) {
      this.exe = (this.deps.sshPath ?? (() => findSsh()))();
    }
    return this.exe;
  }

  // 按上次成功 / 未知 / 上次失败排序路线
  private ordered(rentalId: number, routes: SshRoute[]): SshRoute[] {
    const first = this.chosen.get(rentalId);
    const bad = this.avoid.get(rentalId);
    const list = [...routes];
    const rank = (r: SshRoute): number => (routeKey(r) === first ? 0 : routeKey(r) === bad ? 2 : 1);
    return list.sort((a, b) => rank(a) - rank(b));
  }

  // 实例信息（必须运行中）
  private info(rentalId: number): RentalInfo {
    const info = this.deps.directory.info(rentalId);
    if (!info) throw new SshError('not-running', 'This rental is not in the list any more.');
    if (!info.running) throw new SshError('not-running', `${info.label} is not running. Start it first.`);
    return info;
  }

  // 启动 ssh 子进程
  private spawnSsh(
    info: RentalInfo,
    route: SshRoute,
    opts: { tunnel?: { localPort: number; remotePort: number }; command?: string },
  ): ChildProcess {
    const args = buildSshArgs({
      route,
      knownHostsFile: this.knownHostsFile(info.rentalId),
      tunnel: opts.tunnel,
      command: opts.command,
    });
    mkdirSync(this.deps.knownHostsDir, { recursive: true });
    const spawnFn = this.deps.spawn ?? ((exe, a, o) => nodeSpawn(exe, a, o));
    return spawnFn(this.program(), args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  }

  // 在实例上执行脚本，按路线依次重试（每轮最多两次）
  async run(rentalId: number, script: string, opts: RunOptions = {}): Promise<RunResult> {
    let info = this.info(rentalId);
    const stream = !!opts.stdin && typeof opts.stdin !== 'string';
    let last: SshError | null = null;
    for (let round = 0; round < 2; round += 1) {
      const routes = this.ordered(rentalId, info.routes);
      if (!routes.length) throw new SshError('unreachable', `${info.label} has no ssh address yet; it may still be starting.`);
      for (const route of stream ? routes.slice(0, 1) : routes) {
        try {
          const res = await this.runOn(info, route, script, opts);
          this.chosen.set(rentalId, routeKey(route));
          this.avoid.delete(rentalId);
          return res;
        } catch (err) {
          if (!(err instanceof SshError) || (err.kind !== 'unreachable' && err.kind !== 'transport')) throw err;
          last = err;
          this.deps.directory.note(rentalId, `ssh via ${route.route} failed: ${err.detail || err.message}`);
        }
      }
      if (stream) break;
      const fresh = this.deps.directory.info(rentalId);
      if (!fresh?.running || JSON.stringify(fresh.routes) === JSON.stringify(info.routes)) break;
      info = fresh;
      this.chosen.delete(rentalId);
      this.avoid.delete(rentalId);
    }
    throw last ?? new SshError('unreachable', `${info.label} does not answer.`);
  }

  // 沿一条路线执行
  private runOn(info: RentalInfo, route: SshRoute, script: string, opts: RunOptions): Promise<RunResult> {
    return new Promise<RunResult>((resolve, reject) => {
      let child: ChildProcess;
      try {
        child = this.spawnSsh(info, route, { command: REMOTE_COMMAND });
      } catch (err) {
        reject(err instanceof SshError ? err : new SshError('transport', (err as Error).message));
        return;
      }
      let stdout = '';
      let stderr = '';
      let pending = '';
      let settled = false;
      let timer: NodeJS.Timeout | undefined;
      const finish = (fn: () => void): void => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        opts.signal?.removeEventListener('abort', onAbort);
        fn();
      };
      const kill = (): void => {
        try {
          child.kill();
        } catch {
          // 进程已退出
        }
      };
      const onAbort = (): void => {
        kill();
        finish(() => reject(new SshError('aborted', 'Cancelled.')));
      };
      if (opts.signal?.aborted) {
        kill();
        reject(new SshError('aborted', 'Cancelled.'));
        return;
      }
      opts.signal?.addEventListener('abort', onAbort, { once: true });
      const timeoutMs = opts.timeoutMs ?? 60_000;
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          kill();
          finish(() => reject(new SshError('timeout', `${info.label} did not finish in time.`)));
        }, timeoutMs);
      }
      child.stdout?.on('data', (d: Buffer | string) => {
        const text = d.toString();
        if (stdout.length < MAX_OUTPUT) stdout += text;
        if (opts.onLine) {
          const parts = text.split('\n');
          for (let i = 0; i < parts.length; i += 1) {
            if (pending.length < MAX_LINE) pending += parts[i].slice(0, MAX_LINE - pending.length);
            if (i === parts.length - 1) break;
            const line = pending.replace(/\r$/, '');
            pending = '';
            try {
              opts.onLine(line);
            } catch {
              // 监听者异常不影响执行
            }
          }
        }
      });
      child.stderr?.on('data', (d: Buffer | string) => {
        if (stderr.length < 64 * 1024) stderr += d.toString();
      });
      child.on('error', (err: NodeJS.ErrnoException) => {
        finish(() =>
          reject(
            err.code === 'ENOENT'
              ? new SshError('missing-ssh', 'No ssh program was found. On Windows: add OpenSSH Client in the system settings.')
              : new SshError('transport', `Could not start ssh: ${err.message}`),
          ),
        );
      });
      child.on('close', (code: number | null) => {
        if (pending && opts.onLine) {
          try {
            opts.onLine(pending);
          } catch {
            // 忽略
          }
        }
        finish(() => {
          if (code === 255 || code === null) reject(describeSshFailure(stderr, info.label));
          else resolve({ code, stdout, stderr });
        });
      });
      const stdin = child.stdin;
      if (!stdin) {
        kill();
        finish(() => reject(new SshError('transport', 'ssh has no input stream.')));
        return;
      }
      stdin.on('error', () => undefined);
      const framed = frameScript(script);
      const data = opts.stdin;
      if (data === undefined || typeof data === 'string') {
        stdin.end(typeof data === 'string' ? framed + data : framed);
      } else {
        // 可读流：先送脚本，再管道数据（pipe 结束自动关闭 stdin）
        stdin.write(framed);
        data.on('error', () => {
          kill();
          finish(() => reject(new SshError('transport', 'Reading the file to send failed.')));
        });
        data.pipe(stdin as unknown as Parameters<typeof data.pipe>[0]);
      }
    });
  }

  // 打开一条 SSH 隧道（不重试）
  tunnel(rentalId: number, localPort: number, remotePort: number): TunnelProc {
    const info = this.info(rentalId);
    const route = this.ordered(rentalId, info.routes)[0];
    if (!route) throw new SshError('unreachable', `${info.label} has no ssh address yet.`);
    const child = this.spawnSsh(info, route, { tunnel: { localPort, remotePort } });
    let stderr = '';
    child.stderr?.on('data', (d: Buffer | string) => {
      if (stderr.length < 64 * 1024) stderr += d.toString();
    });
    return {
      kill: () => {
        try {
          child.kill();
        } catch {
          // 已退出
        }
      },
      exited: new Promise((resolve) => {
        child.on('close', (code: number | null) => resolve({ code, stderr }));
        child.on('error', () => resolve({ code: null, stderr }));
      }),
    };
  }
}
