import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { configError, usageError } from '../errors.js';

// 获取 CLI 入口与包目录
function resolveCliPaths() {
  const entry = fileURLToPath(
    new URL('../../bin/yuna-download.js', import.meta.url),
  );
  return { entry, packageDir: path.dirname(path.dirname(entry)) };
}

// 探测当前 shell 环境
export function detectShell({ platform = process.platform, env = process.env } = {}) {
  if (platform === 'win32') {
    const shell = String(env.SHELL ?? '').toLowerCase();
    if (shell.includes('pwsh') || shell.includes('powershell')) {
      return 'powershell';
    }
    if (env.PSModulePath) {
      return 'powershell';
    }
    return 'cmd';
  }
  const shellPath = String(env.SHELL ?? '').toLowerCase();
  const name = path.basename(shellPath);
  if (name.includes('zsh') || env.ZSH_VERSION) {
    return 'zsh';
  }
  if (name.includes('bash') || env.BASH_VERSION) {
    return 'bash';
  }
  if (name.includes('fish')) {
    return 'fish';
  }
  return 'sh';
}

// 探测可用的包管理器
export function detectManager({
  platform = process.platform,
  spawnSyncImpl = spawnSync,
} = {}) {
  for (const manager of ['pnpm', 'npm']) {
    const result = spawnSyncImpl(manager, ['--version'], {
      stdio: 'ignore',
      shell: platform === 'win32',
    });
    if (result?.status === 0) {
      return manager;
    }
  }
  return undefined;
}

// 生成切换目录命令
function cdCommand(shell, packageDir) {
  if (shell === 'powershell') {
    return `Set-Location -LiteralPath "${packageDir}"`;
  }
  if (shell === 'cmd') {
    return `cd /d "${packageDir}"`;
  }
  return `cd "${packageDir}"`;
}

// 生成 PATH 提示
function pathHint(shell, manager) {
  const binCommand = manager === 'npm' ? 'npm prefix -g' : 'pnpm bin -g';
  if (shell === 'powershell' || shell === 'cmd') {
    return `如果提示找不到命令，用 "${binCommand}" 查看全局可执行目录，并仅把该目录追加到当前会话 PATH，不要覆盖现有 PATH。`;
  }
  return `如果提示找不到命令，用 "${binCommand}" 查看全局可执行目录，并仅把该目录前置到当前会话 PATH，不要覆盖现有 PATH。`;
}

// 构建安装计划
export function buildInstallPlan({
  shell,
  manager,
  packageDir,
  entry,
}) {
  const linkCommand = `${manager} link --global`;
  return {
    shell,
    manager,
    cliPath: entry,
    packageDir,
    linkCommand,
    steps: [
      cdCommand(shell, packageDir),
      linkCommand,
      'yuna-download --version',
      `node "${entry}" --help`,
    ],
    pathHint: pathHint(shell, manager),
    applyCommand: [manager, 'link', '--global'],
  };
}

// 输出安装计划
function printPlan(context, plan, applied) {
  if (context.json) {
    context.write(
      `${JSON.stringify(
        {
          ok: true,
          applied,
          shell: plan.shell,
          manager: plan.manager,
          cliPath: plan.cliPath,
          packageDir: plan.packageDir,
          linkCommand: plan.linkCommand,
          steps: plan.steps,
          pathHint: plan.pathHint,
        },
        null,
        2,
      )}\n`,
    );
    return;
  }
  context.write(`检测到的 shell：${plan.shell}\n`);
  context.write(`使用的包管理器：${plan.manager}\n`);
  context.write('安全的安装步骤：\n');
  for (const step of plan.steps) {
    context.write(`  ${step}\n`);
  }
  context.write(`提示：${plan.pathHint}\n`);
  context.write('以上步骤不会修改或覆盖 PATH。\n');
}

// 执行全局链接
function applyLink(context, plan, platform, spawnSyncImpl) {
  context.writeError(
    `正在执行 ${plan.linkCommand}（目录：${plan.packageDir}）...\n`,
  );
  const result = spawnSyncImpl(plan.applyCommand[0], plan.applyCommand.slice(1), {
    cwd: plan.packageDir,
    stdio: 'inherit',
    shell: platform === 'win32',
  });
  if (result?.error) {
    throw configError(`安装失败：${result.error.message}`, {
      cause: result.error,
    });
  }
  if (result?.status !== 0) {
    throw configError(`安装失败：命令退出码 ${result?.status ?? '未知'}`);
  }
  context.write('全局链接完成，请在新终端执行 yuna-download --version 验证。\n');
}

// 一键安装或输出安装步骤
export async function runInstall(context) {
  const platform = context.platform ?? process.platform;
  const env = context.env ?? process.env;
  const spawnSyncImpl = context.spawnSyncImpl ?? spawnSync;
  const { entry, packageDir } = resolveCliPaths();
  const manager =
    context.options.manager ?? detectManager({ platform, spawnSyncImpl });
  if (!manager) {
    throw configError('未检测到 pnpm 或 npm，无法执行全局链接');
  }
  if (context.options.manager && !['npm', 'pnpm'].includes(manager)) {
    throw usageError(`--manager 无效：${manager}（可选 npm / pnpm）`);
  }
  const shell = detectShell({ platform, env });
  const plan = buildInstallPlan({ shell, manager, packageDir, entry });
  const apply = Boolean(context.options.apply);
  if (context.json) {
    if (apply) {
      applyLink(context, plan, platform, spawnSyncImpl);
    }
    printPlan(context, plan, apply);
    return 0;
  }
  printPlan(context, plan, apply);
  if (apply) {
    applyLink(context, plan, platform, spawnSyncImpl);
  } else {
    context.write('未执行安装；确认无误后加 --apply 执行全局链接。\n');
  }
  return 0;
}
