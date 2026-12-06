/**
 * @jest-environment node
 */
/**
 * gitEnvSanitizer 单测 — git 子进程环境隔离（剥离 IDE 注入变量，保留调用方覆盖）。
 */
import { buildGitChildEnv } from '../gitEnvSanitizer';

describe('buildGitChildEnv', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    // 还原被用例注入/删除的变量
    for (const key of Object.keys(process.env)) {
      if (!(key in originalEnv)) {
        delete process.env[key];
      }
    }
    for (const [key, value] of Object.entries(originalEnv)) {
      process.env[key] = value;
    }
  });

  it('剥离宿主 IDE 注入的 git/终端交互变量', () => {
    process.env.GIT_ASKPASS = 'D:/ide/askpass.sh';
    process.env.VSCODE_GIT_ASKPASS_NODE = 'D:/ide/node.exe';
    process.env.VSCODE_GIT_ASKPASS_MAIN = 'D:/ide/askpass-main.js';
    process.env.VSCODE_GIT_IPC_HANDLE = '\\\\.\\pipe\\git-ipc';
    process.env.PAGER = 'more';
    process.env.GIT_TERMINAL_PROMPT = '0';

    const env = buildGitChildEnv();
    expect(env.GIT_ASKPASS).toBeUndefined();
    expect(env.VSCODE_GIT_ASKPASS_NODE).toBeUndefined();
    expect(env.VSCODE_GIT_ASKPASS_MAIN).toBeUndefined();
    expect(env.VSCODE_GIT_IPC_HANDLE).toBeUndefined();
    expect(env.PAGER).toBeUndefined();
    expect(env.GIT_TERMINAL_PROMPT).toBeUndefined();
  });

  it('保留用户全局配置（PATH/HOME 等不在剥离清单内）', () => {
    process.env.PATH = 'D:/bin';
    process.env.HTTPS_PROXY = 'http://proxy:7890';
    const env = buildGitChildEnv();
    expect(env.PATH).toBe('D:/bin');
    expect(env.HTTPS_PROXY).toBe('http://proxy:7890');
  });

  it('调用方覆盖优先：显式提供同名值不被剥离', () => {
    process.env.GIT_ASKPASS = 'D:/ide/askpass.sh';
    process.env.PAGER = 'more';
    const env = buildGitChildEnv({ GIT_ASKPASS: 'D:/custom/askpass.sh', HTTPS_PROXY: 'socks5://127.0.0.1:10808' });
    expect(env.GIT_ASKPASS).toBe('D:/custom/askpass.sh');
    expect(env.PAGER).toBeUndefined();
    expect(env.HTTPS_PROXY).toBe('socks5://127.0.0.1:10808');
  });

  it('空覆盖返回仅剥离后的宿主环境', () => {
    process.env.PATH = 'D:/bin';
    process.env.GIT_SSH = 'D:/ide/ssh.exe';
    const env = buildGitChildEnv();
    expect(env.GIT_SSH).toBeUndefined();
    expect(env.PATH).toBe('D:/bin');
  });
});
