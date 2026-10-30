// info gh CLI 探测与执行测试
// info 覆盖：探测可用/不可用（mock execFn）、runGh 参数传递/超时选项/输出截断、退出码判定

import { detectGhCli, isGhOk, runGh, type GhExecFn } from '../cli';

// info 构造成功回调形态的 execFn 替身
function okExecFn(stdout: string): GhExecFn {
  return (file, args, options, callback) => {
    // info 校验固定选项契约（windowsHide + maxBuffer）
    expect(file).toBe('gh');
    expect(options.windowsHide).toBe(true);
    callback(null, stdout, '');
    return undefined;
  };
}

describe('detectGhCli', () => {
  it('gh --version 成功时返回 available 与版本首行', async () => {
    const seenArgs: string[][] = [];
    const execFn: GhExecFn = (file, args, options, callback) => {
      seenArgs.push([...args]);
      expect(file).toBe('gh');
      expect(options.timeout).toBeGreaterThan(0);
      callback(null, 'gh version 2.63.2 (2025-01-01)\nhttps://github.com/cli/cli\n', '');
      return undefined;
    };
    const result = await detectGhCli(execFn);
    expect(result.available).toBe(true);
    expect(result.version).toBe('gh version 2.63.2 (2025-01-01)');
    expect(seenArgs[0]).toEqual(['--version']);
  });

  it('execFn 报错时返回不可用', async () => {
    const execFn: GhExecFn = (file, args, options, callback) => {
      callback(new Error('ENOENT'), '', '');
      return undefined;
    };
    const result = await detectGhCli(execFn);
    expect(result.available).toBe(false);
    expect(result.version).toBe('');
  });
});

describe('runGh', () => {
  it('透传参数数组并以默认 30s 超时执行', async () => {
    let seenOptions: { timeout: number; windowsHide: boolean; maxBuffer: number } | undefined;
    const execFn: GhExecFn = (file, args, options, callback) => {
      seenOptions = options;
      expect(file).toBe('gh');
      expect([...args]).toEqual(['pr', 'view', '12', '--repo', 'a/b']);
      callback(null, 'PR body', '');
      return undefined;
    };
    const result = await runGh(['pr', 'view', '12', '--repo', 'a/b'], { execFn });
    expect(seenOptions?.timeout).toBe(30_000);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe('PR body');
    expect(isGhOk(result)).toBe(true);
  });

  it('非零退出码时保留 stderr 并标记失败', async () => {
    const execFn: GhExecFn = (file, args, options, callback) => {
      // info NodeJS.ErrnoException.code 声明为 string，数字退出码经 unknown 断言写入
      const err = new Error('command failed') as NodeJS.ErrnoException;
      (err as unknown as { code: number }).code = 4;
      callback(err, '', 'exit status 4');
      return undefined;
    };
    const result = await runGh(['repo', 'view', 'x/y'], { execFn });
    expect(result.code).toBe(4);
    expect(result.stderr).toBe('exit status 4');
    expect(isGhOk(result)).toBe(false);
  });

  it('错误对象无数字 code 时退出码回退 1', async () => {
    const execFn: GhExecFn = (file, args, options, callback) => {
      const err = new Error('timeout') as NodeJS.ErrnoException;
      err.code = 'ETIMEDOUT';
      callback(err, '', '');
      return undefined;
    };
    const result = await runGh(['pr', 'checks', '1'], { execFn });
    expect(result.code).toBe(1);
  });

  it('超过 50KB 的输出被截断', async () => {
    const bigText = 'x'.repeat(60 * 1024);
    const result = await runGh(['pr', 'diff', '1'], { execFn: okExecFn(bigText) });
    expect(Buffer.byteLength(result.stdout, 'utf8')).toBeLessThanOrEqual(50 * 1024);
  });
});
