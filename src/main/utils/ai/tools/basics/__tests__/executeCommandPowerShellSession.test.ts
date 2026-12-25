// info 会话型 PowerShell 执行器集成测试
// info 使用真实 PowerShell 验证状态保留、流分离、串行、超时及取消
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  disposeAllPowerShellSessions,
  runPersistentPowerShellCommand,
} from '../executeCommandPowerShellSession';
import { getShellConfig } from '../executeCommandShell';

/** 非 Windows 平台跳过真实 PowerShell 集成测试 */
const describeWindows = process.platform === 'win32' ? describe : describe.skip;

/** 当前解析到的 PowerShell 路径 */
const shellPath = getShellConfig().shell;

/**
 * 构造唯一会话键
 * @param label - 测试标识
 * @returns 会话键
 */
function createSessionKey(label: string): string {
  return `yuna-pwsh-test-${label}-${randomUUID()}`;
}

/**
 * 在指定会话中执行命令
 * @param sessionKey - 会话键
 * @param command - 命令
 * @param extra - 覆盖项
 * @returns 执行结果
 */
function run(
  sessionKey: string,
  command: string,
  extra?: {
    timeoutMs?: number;
    signal?: AbortSignal;
    shellPath?: string;
  },
) {
  return runPersistentPowerShellCommand({
    sessionKey,
    command,
    shellPath: extra?.shellPath ?? shellPath,
    cwd: os.tmpdir(),
    env: process.env,
    timeoutMs: extra?.timeoutMs ?? 15_000,
    maxOutputBytes: 1024 * 1024,
    ...(extra?.signal ? { signal: extra.signal } : {}),
  });
}

describeWindows('runPersistentPowerShellCommand', () => {
  afterAll(() => {
    disposeAllPowerShellSessions();
  });

  it('同一会话保留变量、函数、环境变量及当前目录', async () => {
    const key = createSessionKey('state');
    await run(
      key,
      '$yunaPersistValue = 41; function Add-YunaOne { param($value) $value + 1 }',
    );
    const calculated = await run(
      key,
      '$yunaPersistValue = Add-YunaOne $yunaPersistValue; Write-Output $yunaPersistValue',
    );
    expect(calculated.stdout.trim()).toBe('42');

    const targetDir = os.tmpdir().replace(/'/g, "''");
    const moved = await run(
      key,
      `Set-Location -LiteralPath '${targetDir}'; $env:YUNA_PERSIST_MARKER = 'kept'; Write-Output $env:YUNA_PERSIST_MARKER`,
    );
    expect(moved.stdout).toContain('kept');
    expect(moved.cwd?.toLowerCase()).toBe(os.tmpdir().toLowerCase());

    const environment = await run(key, '$env:YUNA_PERSIST_MARKER');
    expect(environment.stdout.trim()).toBe('kept');
    expect(environment.cwd?.toLowerCase()).toBe(os.tmpdir().toLowerCase());
  });

  it('区分标准输出与标准错误并保留退出码', async () => {
    const key = createSessionKey('streams');
    const result = await run(
      key,
      'cmd.exe /d /c "echo yuna-out & echo yuna-err 1>&2 & exit /b 7"',
    );
    expect(result.stdout).toContain('yuna-out');
    expect(result.stderr).toContain('yuna-err');
    expect(result.code).toBe(7);
    expect(result.termination).toBe('exit');
  });

  it('对象输出保持 PowerShell 表格格式并完整返回', async () => {
    const key = createSessionKey('format');
    const result = await run(
      key,
      'Get-Process -Id $PID | Select-Object Id, ProcessName',
    );
    expect(result.stdout).toContain('Id');
    expect(result.stdout).toContain('ProcessName');
    expect(result.stdout).not.toContain('__YUNA_PWSH_');
    expect(result.code).toBe(0);
  });

  it('直接写宿主控制台与信息流的文本均进入标准输出', async () => {
    const key = createSessionKey('host-output');
    const result = await run(
      key,
      "Write-Host 'host-note'; [Console]::Out.WriteLine('console-note'); Write-Output 'stream-note'",
    );
    expect(result.stdout).toContain('host-note');
    expect(result.stdout).toContain('console-note');
    expect(result.stdout).toContain('stream-note');
    expect(result.stdout).not.toContain('__YUNA_PWSH_');
  });

  it('同一会话的并发调用按顺序复用进程', async () => {
    const key = createSessionKey('queue');
    const [producer, consumer] = await Promise.all([
      run(
        key,
        'Start-Sleep -Milliseconds 120; $yunaQueueValue = 7; Write-Output "set"',
      ),
      run(key, 'Write-Output ($yunaQueueValue + 1)'),
    ]);
    expect(producer.stdout).toContain('set');
    expect(consumer.stdout.trim()).toBe('8');
    expect(producer.pid).toBeGreaterThan(0);
    expect(consumer.pid).toBe(producer.pid);
  });

  it('超时后终止进程树并在下一条命令重建会话', async () => {
    const key = createSessionKey('timeout');
    await run(key, '$yunaTimeoutValue = 9');
    const timedOut = await run(
      key,
      'Write-Output "before-timeout"; Start-Sleep -Seconds 10',
      { timeoutMs: 500 },
    );
    expect(timedOut.termination).toBe('timeout');
    expect(timedOut.killed).toBe(true);
    expect(timedOut.code).toBe(124);
    expect(timedOut.stdout).toContain('before-timeout');

    const recreated = await run(
      key,
      'Write-Output ("value=" + $yunaTimeoutValue)',
    );
    expect(recreated.stdout).toContain('value=');
    expect(recreated.pid).not.toBe(timedOut.pid);
  });

  it('取消信号终止当前命令', async () => {
    const key = createSessionKey('abort');
    const controller = new AbortController();
    const pending = run(key, 'Start-Sleep -Seconds 10', {
      timeoutMs: 15_000,
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 250);
    const aborted = await pending;
    expect(aborted.termination).toBe('signal');
    expect(aborted.killed).toBe(true);

    const afterAbort = await run(key, 'Write-Output "recreated"');
    expect(afterAbort.stdout).toContain('recreated');
  });

  it('Windows PowerShell 5.1 同样支持会话复用', async () => {
    const legacyShell = path.join(
      process.env.SystemRoot || 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe',
    );
    if (!fs.existsSync(legacyShell)) {
      return;
    }
    const key = createSessionKey('legacy');
    await run(key, '$yunaLegacyValue = 40', { shellPath: legacyShell });
    const result = await run(
      key,
      '$yunaLegacyValue = $yunaLegacyValue + 2; Write-Output $yunaLegacyValue',
      { shellPath: legacyShell },
    );
    expect(result.stdout.trim()).toBe('42');
  });
});
