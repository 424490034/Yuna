import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildInstallPlan,
  detectManager,
  detectShell,
  runInstall,
} from '../src/commands/install.js';
import { main } from '../src/cli.js';
import { ExitCode } from '../src/errors.js';

// 模拟 spawnSync 成功
function successSpawn() {
  return { status: 0 };
}

// 模拟 spawnSync 失败
function failureSpawn() {
  return { status: 1 };
}

test('探测 Windows PowerShell 与 CMD', () => {
  assert.equal(
    detectShell({ platform: 'win32', env: { PSModulePath: 'C:\\Modules' } }),
    'powershell',
  );
  assert.equal(
    detectShell({
      platform: 'win32',
      env: { ComSpec: 'C:\\Windows\\System32\\cmd.exe' },
    }),
    'cmd',
  );
});

test('探测 bash、zsh 与 sh', () => {
  assert.equal(
    detectShell({ platform: 'linux', env: { SHELL: '/bin/bash' } }),
    'bash',
  );
  assert.equal(
    detectShell({ platform: 'darwin', env: { SHELL: '/bin/zsh' } }),
    'zsh',
  );
  assert.equal(detectShell({ platform: 'linux', env: {} }), 'sh');
});

test('优先探测 pnpm，回退 npm', () => {
  const calls = [];
  const spawn = (command, args, options) => {
    calls.push({ command, args, options });
    return command === 'pnpm' ? successSpawn() : failureSpawn();
  };
  assert.equal(detectManager({ platform: 'linux', spawnSyncImpl: spawn }), 'pnpm');
  assert.equal(calls[0].command, 'pnpm');

  const fallback = (command) =>
    command === 'npm' ? successSpawn() : failureSpawn();
  assert.equal(
    detectManager({ platform: 'linux', spawnSyncImpl: fallback }),
    'npm',
  );
  assert.equal(detectManager({ platform: 'linux', spawnSyncImpl: failureSpawn }), undefined);
});

test('安装计划包含 shell 命令且不覆盖 PATH', () => {
  const plan = buildInstallPlan({
    shell: 'bash',
    manager: 'pnpm',
    packageDir: '/repo/tools/download-cli',
    entry: '/repo/tools/download-cli/bin/yuna-download.js',
  });
  assert.deepEqual(plan.steps, [
    'cd "/repo/tools/download-cli"',
    'pnpm link --global',
    'yuna-download --version',
    'node "/repo/tools/download-cli/bin/yuna-download.js" --help',
  ]);
  assert.match(plan.pathHint, /不要覆盖/);

  const cmdPlan = buildInstallPlan({
    shell: 'cmd',
    manager: 'npm',
    packageDir: 'C:\\repo\\tools\\download-cli',
    entry: 'C:\\repo\\tools\\download-cli\\bin\\yuna-download.js',
  });
  assert.match(cmdPlan.steps[0], /^cd \/d /);
});

test('未加 --apply 时只输出计划', async () => {
  const output = [];
  let spawnCalls = 0;
  const code = await runInstall({
    options: { manager: 'pnpm', json: true },
    json: true,
    platform: 'linux',
    env: { SHELL: '/bin/zsh' },
    spawnSyncImpl: () => {
      spawnCalls += 1;
      return successSpawn();
    },
    write: (text) => output.push(text),
    writeError: () => {},
  });

  assert.equal(code, ExitCode.OK);
  assert.equal(spawnCalls, 0);
  const payload = JSON.parse(output.join(''));
  assert.equal(payload.shell, 'zsh');
  assert.equal(payload.manager, 'pnpm');
  assert.equal(payload.linkCommand, 'pnpm link --global');
  assert.match(payload.steps[0], /^cd /);
});

test('--apply 在 CLI 目录执行全局链接', async () => {
  const calls = [];
  const errors = [];
  const code = await main(['install', '--apply', '--manager', 'npm'], {
    env: { SHELL: '/bin/bash' },
    platform: 'linux',
    spawnSyncImpl: (command, args, options) => {
      calls.push({ command, args, options });
      return successSpawn();
    },
    write: () => {},
    writeError: (text) => errors.push(text),
  });

  assert.equal(code, ExitCode.OK);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, 'npm');
  assert.deepEqual(calls[0].args, ['link', '--global']);
  const packageDir = path.dirname(
    path.dirname(fileURLToPath(new URL('../bin/yuna-download.js', import.meta.url))),
  );
  assert.equal(calls[0].options.cwd, packageDir);
  assert.match(errors.join(''), /正在执行 npm link --global/);
});
