// info Claude OAuth 登录状态探测（只读不取值：mac 走 Keychain 存在性，其余平台走凭据文件存在性）
import { exec } from 'child_process';
import { existsSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { getShellEnv } from '../../shellEnv';

// info 登录探测结果（source 标记探测途径，none 表示探测过程失败）
export interface ClaudeLoginStatus {
  loggedIn: boolean;
  source: 'keychain' | 'file' | 'none';
}

// info 凭据文件路径（与终端启动 CLI 的实际读取路径一致）
// info GUI 进程不继承 shell rc 导出的变量，须经 getShellEnv（登录 shell 环境）解析，否则会误报未登录
async function credentialsPath(): Promise<string> {
  let configDir: string | undefined;
  try {
    configDir =
      (await getShellEnv()).CLAUDE_CONFIG_DIR || process.env.CLAUDE_CONFIG_DIR;
  } catch {
    configDir = process.env.CLAUDE_CONFIG_DIR;
  }
  return configDir
    ? join(configDir, '.credentials.json')
    : join(homedir(), '.claude', '.credentials.json');
}

// info mac Keychain 存在性探测（不带 -w，只看退出码，不读取秘密避免触发 ACL）
// info 传入 signal 时随请求中止，面板关闭/诊断取消后不再空等 3s 超时
function probeKeychain(signal?: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    exec(
      'security find-generic-password -s "Claude Code-credentials"',
      { timeout: 3000, signal },
      (error) => {
        // info 退出码 0 = 条目存在；中止/超时按未登录处理
        resolve(!error);
      },
    );
  });
}

// info 无 signal 的探测共享在途请求：面板与诊断并发触发时只起一次子进程
let inflightProbe: Promise<ClaudeLoginStatus> | null = null;

/** 实际探测实现（凭据文件 / Keychain 分支） */
async function probeClaudeLogin(signal?: AbortSignal): Promise<ClaudeLoginStatus> {
  try {
    if (process.platform === 'darwin') {
      const loggedIn = await probeKeychain(signal);
      return { loggedIn, source: 'keychain' };
    }
    return { loggedIn: existsSync(await credentialsPath()), source: 'file' };
  } catch {
    return { loggedIn: false, source: 'none' };
  }
}

/**
 * 探测 Claude OAuth 登录状态
 * mac：Keychain 条目存在性；win/linux：.credentials.json 存在性
 * 探测过程异常时返回 loggedIn:false + source:none，不向上抛错
 * 不带 signal 时并发调用合并为一次探测；带 signal 时按调用方中止语义单独执行
 */
export async function checkClaudeLogin(
  options: { signal?: AbortSignal } = {},
): Promise<ClaudeLoginStatus> {
  const { signal } = options;
  // info 可中止调用不并入共享请求，避免一个调用方取消影响其他等待者
  if (signal) return probeClaudeLogin(signal);
  if (inflightProbe) return inflightProbe;
  inflightProbe = probeClaudeLogin().finally(() => {
    inflightProbe = null;
  });
  return inflightProbe;
}
