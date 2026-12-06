// info gh CLI 登录基础设施
// info 职责：发起 gh auth login -w 设备码登录（捕获一次性码与验证 URL）+ 查询登录状态
// info gh 原生 device flow：用户在浏览器输入一次性码完成授权，gh 进程自动收尾并持久化凭证
// info 全程 execFile/spawn 参数数组，禁止 shell 拼接（与 cli.ts 同安全基线）

import { spawn, execFile } from 'node:child_process';
import { resolveGhCommand } from './cli';

// info gh auth login 子进程默认超时（毫秒）：device flow 用户操作上限 15 分钟（GitHub 侧限制）
const GH_LOGIN_TIMEOUT_MS = 15 * 60 * 1000;
// info gh auth status 探测超时（毫秒）
const GH_AUTH_STATUS_TIMEOUT_MS = 10_000;

// info 设备码登录会话（单例：同时只允许一个登录流程）
export interface GhLoginSession {
  // info 一次性设备码（如 3F98-EB4F）
  code: string;
  // info 用户需在浏览器打开的验证地址（https://github.com/login/device）
  url: string;
}

// info 登录状态查询结果
export interface GhAuthStatus {
  // info 是否已登录（任一 GitHub host）
  loggedIn: boolean;
  // info 已登录账号名（解析自 gh auth status 输出，未登录为空）
  user: string;
}

// info 进行中的登录子进程（单例；重复调用 startGhLogin 时先终止旧流程）
let activeLoginProcess: ReturnType<typeof spawn> | null = null;

/**
 * 解析 gh 命令执行结果中的登录状态
 * @param code 退出码（0=已登录）
 * @param output 合并后的 stdout+stderr 文本
 */
function parseAuthStatus(code: number, output: string): GhAuthStatus {
  if (code !== 0) {
    return { loggedIn: false, user: '' };
  }
  // info gh auth status 已登录输出形如：
  //   github.com
  //     ✓ Logged in to github.com account xxx (keyring)
  // 取 account 后首个 token 作为用户名
  const match = output.match(/account\s+(\S+)/i);
  return { loggedIn: true, user: match?.[1] ?? '' };
}

/**
 * 发起 gh 设备码登录（幂等单例：重复调用会终止旧流程重新发起）
 * gh auth login -w 非 TTY 下立即输出一次性码与验证 URL 并保持进程等待授权，
 * 用户在浏览器完成授权后 gh 自动持久化凭证并退出
 * @returns 设备码与验证 URL；gh 启动失败时抛错（调用方转 500 文案）
 */
export async function startGhLogin(): Promise<GhLoginSession> {
  // info 单例约束：终止旧的等待中流程，避免多个 gh 进程同时等待授权
  if (activeLoginProcess) {
    activeLoginProcess.kill();
    activeLoginProcess = null;
  }

  return new Promise<GhLoginSession>((resolve, reject) => {
    const ghCommand = resolveGhCommand();
    const child = spawn(
      ghCommand,
      ['auth', 'login', '-w'],
      {
        timeout: GH_LOGIN_TIMEOUT_MS,
        windowsHide: true,
        shell: false,
        // info 禁用 stdio 继承：完全经管道捕获一次性码与 URL
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    let output = '';
    const collect = (chunk: Buffer | string) => {
      output += String(chunk);
    };
    child.stdout?.on('data', collect);
    child.stderr?.on('data', collect);

    // info gh 输出一次性码与 URL 后即认为会话已建立，立即返回给 UI（进程继续后台等待授权）
    // info 兼容两种输出格式：
    //   TTY：      ! First copy your one-time code: 3F98-EB4F
    //   pipe：     ! One-time code (3F98-EB4F) copied to clipboard（gh 检测到剪贴板可用时自动复制）
    const codeTimer = setInterval(() => {
      const codeMatch = output.match(/one-time code[:\s]*\(?([A-Z0-9]{4,}-[A-Z0-9]{4,})\)?/i);
      const urlMatch = output.match(/Open this URL[^:]*:\s*(\S+)/i);
      if (codeMatch && urlMatch) {
        clearInterval(codeTimer);
        resolve({ code: codeMatch[1], url: urlMatch[1] });
      }
    }, 200);

    const finish = () => {
      clearInterval(codeTimer);
    };
    child.on('error', (err) => {
      finish();
      activeLoginProcess = null;
      reject(err);
    });
    child.on('exit', () => {
      finish();
      if (activeLoginProcess === child) {
        activeLoginProcess = null;
      }
    });

    activeLoginProcess = child;
  });
}

/**
 * 查询 gh 登录状态（gh auth status，退出码 0 = 已登录）
 */
export async function getGhAuthStatus(): Promise<GhAuthStatus> {
  const ghCommand = resolveGhCommand();
  return new Promise((resolve) => {
    execFile(
      ghCommand,
      ['auth', 'status'],
      { timeout: GH_AUTH_STATUS_TIMEOUT_MS, windowsHide: true, maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => {
        // info 退出码：错误对象带数字 code 时优先，否则错误回退 1、成功为 0
        const rawCode: unknown = error ? (error as NodeJS.ErrnoException).code : undefined;
        const code = typeof rawCode === 'number' ? rawCode : error ? 1 : 0;
        resolve(parseAuthStatus(code, `${stdout}\n${stderr}`));
      },
    );
  });
}
