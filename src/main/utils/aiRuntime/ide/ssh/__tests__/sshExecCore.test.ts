/**
 * SSH 一次性执行核心测试：转义、命令构建、复用参数与输出解析。
 */
import * as path from 'node:path';

import {
  buildRemoteSearchCommand,
  buildSshRemoteExecArgv,
  buildSshRemoteFileUrl,
  escapeRemoteShellArg,
  parseRemoteFindOutput,
  parseRemoteGrepOutput,
} from '../sshExecCore';

/** 测试主目录 */
const HOME = path.resolve('/home/tester');

/** 测试执行目标 */
const TARGET = {
  sshHost: 'example.com',
  sshPort: 2222,
  sshUser: 'deploy',
  sshIdentityFile: '/home/tester/.ssh/id_ed25519',
  sshReadyTimeout: 20_000,
};

describe('SSH 一次性执行核心', () => {
  it('POSIX 单引号转义：单引号断开重组，注入内容不脱离引号', () => {
    expect(escapeRemoteShellArg('plain')).toBe("'plain'");
    expect(escapeRemoteShellArg("a'b")).toBe(`'a'"'"'b'`);
    const injected = escapeRemoteShellArg("x'; rm -rf / #");
    expect(injected).toBe(`'x'"'"'; rm -rf / #'`);
    expect(injected).not.toContain("x'; rm");
  });

  it('grep 命令：rg 优先、grep 回退、模式与路径均转义、大小写可关', () => {
    const command = buildRemoteSearchCommand({
      kind: 'grep',
      pattern: "foo' bar",
      remotePath: '/srv/app/src',
      caseSensitive: false,
    });
    expect(command).toContain('command -v rg');
    expect(command).toContain('grep -R -n -I -E');
    expect(command).toContain(escapeRemoteShellArg("foo' bar"));
    expect(command).toContain(escapeRemoteShellArg('/srv/app/src'));
    expect(command).toContain('-i ');
    expect(command).toContain('| head -n 2000');
  });

  it('glob 命令：单条 find 列文件（带路径转义与行数上限）', () => {
    const command = buildRemoteSearchCommand({
      kind: 'glob',
      pattern: '',
      remotePath: "/srv/a b'c",
      maxLines: 10,
    });
    expect(command).toBe(`find ${escapeRemoteShellArg("/srv/a b'c")} -type f -print 2>/dev/null | head -n 10`);
  });

  it('grep 输出解析：路径含冒号时按最后一段数字切分', () => {
    const parsed = parseRemoteGrepOutput('/srv/a:b/file.ts:42:const x = 1\r\n/srv/plain.ts:7:foo');
    expect(parsed).toEqual([
      { path: '/srv/a:b/file.ts', line: 42, text: 'const x = 1' },
      { path: '/srv/plain.ts', line: 7, text: 'foo' },
    ]);
  });

  it('find 输出解析：去空行与 CR', () => {
    expect(parseRemoteFindOutput('/a\n\n/b\r\n')).toEqual(['/a', '/b']);
  });

  it('远端路径 URL：逐段百分号编码，保留分隔斜杠', () => {
    expect(buildSshRemoteFileUrl('prod', '/srv/a b/c#d?e%f')).toBe(
      'ssh://prod/srv/a%20b/c%23d%3Fe%25f',
    );
  });

  it('执行参数：Unix 默认 ControlMaster，Windows 降级；私钥/端口/命令顺序稳定', () => {
    const linux = buildSshRemoteExecArgv({
      target: TARGET,
      command: 'echo ok',
      home: HOME,
      platform: 'linux',
    });
    expect(linux.file).toBe('ssh');
    expect(linux.args).toContain('BatchMode=yes');
    expect(linux.args.some((arg) => arg.startsWith('ControlPath='))).toBe(true);
    expect(linux.args).toContain('ControlMaster=auto');
    expect(linux.args).toContain('-i');
    expect(linux.args).toContain('/home/tester/.ssh/id_ed25519');
    expect(linux.args).toContain('-p');
    expect(linux.args).toContain('2222');
    expect(linux.args).toContain('deploy@example.com');
    expect(linux.args[linux.args.length - 1]).toBe('echo ok');
    expect(linux.args.indexOf('deploy@example.com')).toBe(linux.args.length - 2);

    const win = buildSshRemoteExecArgv({
      target: TARGET,
      command: 'echo ok',
      home: HOME,
      platform: 'win32',
    });
    expect(win.file).toBe('ssh.exe');
    expect(win.args).not.toContain('ControlMaster=auto');
  });

  it('执行参数：命令作为最后一个参数整体传递', () => {
    const plan = buildSshRemoteExecArgv({
      target: TARGET,
      command: "rg -e 'x' -- '/srv'",
      home: HOME,
      platform: 'linux',
    });
    expect(plan.args[plan.args.length - 1]).toBe("rg -e 'x' -- '/srv'");
  });
});
