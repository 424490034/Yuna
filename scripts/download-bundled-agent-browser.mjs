#!/usr/bin/env node

import { path, fs, os, echo, chalk, argv } from 'zx';
import { fileURLToPath } from 'url';
import { EnvHttpProxyAgent, setGlobalDispatcher } from 'undici';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AGENT_BROWSER_VERSION = 'v0.27.0';
const BASE_URL = `https://github.com/vercel-labs/agent-browser/releases/download/${AGENT_BROWSER_VERSION}`;
const OUTPUT_BASE = path.join(ROOT_DIR, 'resources', 'bin');

// info 存在代理环境变量时启用代理（install:all 会注入，亦可用户手动设置），与 curl 系下载脚本行为对齐
if (
  process.env.HTTPS_PROXY ||
  process.env.https_proxy ||
  process.env.HTTP_PROXY ||
  process.env.http_proxy
) {
  setGlobalDispatcher(new EnvHttpProxyAgent());
}

// 平台/架构到 agent-browser 发布资源的映射
// win32-arm64 没有原生资源，复用 win32-x64 二进制（通过 WoA 模拟运行）
const TARGETS = {
  'darwin-arm64': {
    asset: 'agent-browser-darwin-arm64',
    binName: 'agent-browser',
  },
  'darwin-x64': {
    asset: 'agent-browser-darwin-x64',
    binName: 'agent-browser',
  },
  'win32-x64': {
    asset: 'agent-browser-win32-x64.exe',
    binName: 'agent-browser.exe',
  },
  'win32-arm64': {
    asset: 'agent-browser-win32-x64.exe',
    binName: 'agent-browser.exe',
  },
  'linux-arm64': {
    asset: 'agent-browser-linux-arm64',
    binName: 'agent-browser',
  },
  'linux-x64': {
    asset: 'agent-browser-linux-x64',
    binName: 'agent-browser',
  },
};

// 用于多架构打包的平台分组
const PLATFORM_GROUPS = {
  mac: ['darwin-x64', 'darwin-arm64'],
  win: ['win32-x64', 'win32-arm64'],
  linux: ['linux-x64', 'linux-arm64'],
};

// 收集每个目标的安装结果，用于 CI/管道日志中的最终摘要
const installed = [];

// 格式化字节大小为可读字符串
function formatBytes(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB (${bytes} bytes)`;
}

// 下载并安装单个平台-架构目标的 agent-browser 二进制
async function setupTarget(id) {
  const target = TARGETS[id];
  if (!target) {
    echo(chalk.yellow(`⚠️ 目标 ${id} 不受此脚本支持。`));
    return;
  }

  const targetDir = path.join(OUTPUT_BASE, id);
  const destBin = path.join(targetDir, target.binName);
  const downloadUrl = `${BASE_URL}/${target.asset}`;
  const reusesX64 = id === 'win32-arm64';

  echo(chalk.blue(`\n📦 [agent-browser ${AGENT_BROWSER_VERSION}] 正在为 ${id} 安装...`));
  echo(`   资源:  ${target.asset}${reusesX64 ? ' (无原生 arm64 资源；复用 win32-x64)' : ''}`);
  echo(`   目标:  ${destBin}`);

  // 仅删除我们自己的二进制文件，保留目录（避免删除 uv/node 等其他二进制文件）
  if (await fs.pathExists(destBin)) {
    await fs.remove(destBin);
  }
  await fs.ensureDir(targetDir);

  // 下载（裸二进制文件 — 无需解压）
  const startedAt = Date.now();
  echo(`   ⬇️  正在下载: ${downloadUrl}`);
  const response = await fetch(downloadUrl);
  if (!response.ok) {
    throw new Error(`下载 ${target.asset} 失败: ${response.status} ${response.statusText}`);
  }
  const buffer = await response.arrayBuffer();
  await fs.writeFile(destBin, Buffer.from(buffer));

  // 权限修正（Windows 下跳过）
  if (os.platform() !== 'win32') {
    await fs.chmod(destBin, 0o755);
  }

  const { size } = await fs.stat(destBin);
  const elapsedMs = Date.now() - startedAt;
  echo(chalk.green(`   ✅ 已安装 ${id}: ${formatBytes(size)} 耗时 ${(elapsedMs / 1000).toFixed(1)}s`));

  installed.push({ id, asset: target.asset, dest: destBin, size });
}

// 打印安装摘要
function printSummary() {
  echo(chalk.cyan(`\n──────── agent-browser 安装摘要 ────────`));
  echo(chalk.cyan(`版本: ${AGENT_BROWSER_VERSION}`));
  if (installed.length === 0) {
    echo(chalk.yellow(`未安装任何二进制文件。`));
  } else {
    for (const item of installed) {
      echo(`  • ${item.id.padEnd(13)} ${formatBytes(item.size).padEnd(28)} ${item.dest}`);
    }
    echo(chalk.cyan(`总计: 已安装 ${installed.length} 个二进制文件。`));
  }
  echo(chalk.cyan(`───────────────────────────────────────────────`));
}

// 主逻辑
const downloadAll = argv.all;
const platform = argv.platform;

echo(chalk.cyan(`🔧 agent-browser 打包工具 — 版本 ${AGENT_BROWSER_VERSION}`));
echo(chalk.cyan(`   源:   ${BASE_URL}`));
echo(chalk.cyan(`   输出: ${OUTPUT_BASE}/<platform-arch>/`));

if (downloadAll) {
  echo(chalk.cyan(`🌐 正在为所有支持的平台下载 agent-browser 二进制文件...`));
  for (const id of Object.keys(TARGETS)) {
    await setupTarget(id);
  }
} else if (platform) {
  const targets = PLATFORM_GROUPS[platform];
  if (!targets) {
    echo(chalk.red(`❌ 未知平台: ${platform}`));
    echo(`可用平台: ${Object.keys(PLATFORM_GROUPS).join(', ')}`);
    process.exit(1);
  }

  echo(chalk.cyan(`🎯 正在为平台 ${platform} 下载 agent-browser 二进制文件`));
  echo(`   架构: ${targets.join(', ')}`);
  for (const id of targets) {
    await setupTarget(id);
  }
} else {
  const currentId = `${os.platform()}-${os.arch()}`;
  echo(chalk.cyan(`💻 检测到系统: ${currentId}`));

  if (TARGETS[currentId]) {
    await setupTarget(currentId);
  } else {
    echo(chalk.red(`❌ 当前系统 ${currentId} 不在支持的下载列表中。`));
    echo(`支持的平台: ${Object.keys(TARGETS).join(', ')}`);
    echo(`\n提示: 使用 --platform=<platform> 为指定平台下载`);
    echo(`      使用 --all 为所有平台下载`);
    process.exit(1);
  }
}

printSummary();

echo(chalk.green(`\n🎉 完成！`));
