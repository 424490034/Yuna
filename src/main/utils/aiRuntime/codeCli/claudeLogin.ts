// info Claude OAuth 登录状态探测（只读不取值：mac 走 Keychain 存在性，其余平台走凭据文件存在性）
import { exec } from 'child_process';
import { existsSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

// info 登录探测结果（source 标记探测途径，none 表示探测过程失败）
export interface ClaudeLoginStatus {
  loggedIn: boolean;
  source: 'keychain' | 'file' | 'none';
}

// info 凭据文件路径（与终端启动 CLI 的实际读取路径对齐）
// info GUI 进程不继承 shell rc 导出的变量，须经 getShellEnv（登录 shell 环境）解析，否则会误报未登录（对齐原版）
async function credentialsPath(): Promise<string> {
  let configDir: string | undefined;
  try {
    const { getShellEnv } = await import('../mcp/transport');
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
function probeKeychain(): Promise<boolean> {
  return new Promise((resolve) => {
    exec(
      'security find-generic-password -s "Claude Code-credentials"',
      { timeout: 3000 },
      (error) => {
        // info 退出码 0 = 条目存在
        resolve(!error);
      },
    );
  });
}

/**
 * 探测 Claude OAuth 登录状态
 * mac：Keychain 条目存在性；win/linux：.credentials.json 存在性
 * 探测过程异常时返回 loggedIn:false + source:none，不向上抛错
 */
export async function checkClaudeLogin(): Promise<ClaudeLoginStatus> {
  try {
    if (process.platform === 'darwin') {
      const loggedIn = await probeKeychain();
      return { loggedIn, source: 'keychain' };
    }
    return { loggedIn: existsSync(await credentialsPath()), source: 'file' };
  } catch {
    return { loggedIn: false, source: 'none' };
  }
}
