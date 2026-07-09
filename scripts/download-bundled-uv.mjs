#!/usr/bin/env zx

import 'zx/globals';
import { fileURLToPath } from 'url';
import { createConnection } from 'net';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const ROOT_DIR = projectRoot;
const UV_VERSION = '0.10.0';
const BASE_URL = `https://github.com/astral-sh/uv/releases/download/${UV_VERSION}`;
const OUTPUT_BASE = path.join(ROOT_DIR, 'resources', 'bin');
const PROXY_HOST = '127.0.0.1';
const PROXY_PORT = 10808;
const PROXY_URL = `http://${PROXY_HOST}:${PROXY_PORT}`;

/**
 * 检测代理端口是否可用
 * @returns {Promise<boolean>}
 */
async function checkProxyAvailable() {
  return new Promise((resolve) => {
    const socket = createConnection({ host: PROXY_HOST, port: PROXY_PORT, timeout: 2000 });
    socket.on('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.on('error', () => {
      resolve(false);
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

// CI 环境检测：GitHub Actions / GitLab CI 等不存在本地代理，跳过探测
const isCI = process.env.CI === 'true' || process.env.GITHUB_ACTIONS === 'true';
const useProxy = isCI ? false : await checkProxyAvailable();
if (useProxy) {
  echo(chalk.green`🔌 Proxy detected at ${PROXY_URL}, using proxy for downloads`);
  process.env.HTTP_PROXY = PROXY_URL;
  process.env.HTTPS_PROXY = PROXY_URL;
  process.env.http_proxy = PROXY_URL;
  process.env.https_proxy = PROXY_URL;
} else {
  echo(chalk.yellow`⚠️ Proxy not available, using direct download`);
}

// Mapping Node platforms/archs to uv release naming
const TARGETS = {
  'darwin-arm64': {
    filename: 'uv-aarch64-apple-darwin.tar.gz',
    binName: 'uv',
  },
  'darwin-x64': {
    filename: 'uv-x86_64-apple-darwin.tar.gz',
    binName: 'uv',
  },
  'win32-arm64': {
    filename: 'uv-aarch64-pc-windows-msvc.zip',
    binName: 'uv.exe',
  },
  'win32-x64': {
    filename: 'uv-x86_64-pc-windows-msvc.zip',
    binName: 'uv.exe',
  },
  'linux-arm64': {
    filename: 'uv-aarch64-unknown-linux-gnu.tar.gz',
    binName: 'uv',
  },
  'linux-x64': {
    filename: 'uv-x86_64-unknown-linux-gnu.tar.gz',
    binName: 'uv',
  }
};

// Platform groups for building multi-arch packages
const PLATFORM_GROUPS = {
  'mac': ['darwin-x64', 'darwin-arm64'],
  'win': ['win32-x64', 'win32-arm64'],
  'linux': ['linux-x64', 'linux-arm64']
};

// 下载并设置 uv 二进制文件
async function setupTarget(id) {
  const target = TARGETS[id];
  if (!target) {
    echo(chalk.yellow`⚠️ Target ${id} is not supported by this script.`);
    return;
  }

  const targetDir = path.join(OUTPUT_BASE, id);
  const tempDir = path.join(ROOT_DIR, 'temp_uv_extract');
  const archivePath = path.join(ROOT_DIR, target.filename);

  echo(chalk.blue`📦 Setting up uv for ${id}...`);

  // 清理和准备目录
  await fs.remove(targetDir);
  await fs.remove(tempDir);
  await fs.ensureDir(targetDir);
  await fs.ensureDir(tempDir);

  try {
    // 下载（根据代理可用性决定是否使用代理）
    const downloadUrl = `${BASE_URL}/${target.filename}`;
    echo`⬇️ Downloading: ${downloadUrl}`;
    const { execSync } = await import('child_process');
    const proxyArg = useProxy ? `-x ${PROXY_URL}` : '';
    const cmd = `curl.exe ${proxyArg} -L -o ${archivePath} ${downloadUrl}`.trim().replace(/\s+/g, ' ');
    execSync(cmd, { stdio: 'inherit' });

    // 解压
    echo`📂 Extracting...`;
    if (target.filename.endsWith('.zip')) {
      if (os.platform() === 'win32') {
        const { execFileSync } = await import('child_process');
        const psCommand = `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory('${archivePath.replace(/'/g, "''")}', '${tempDir.replace(/'/g, "''")}')`;
        execFileSync('powershell.exe', ['-NoProfile', '-Command', psCommand], { stdio: 'inherit' });
      } else {
        await $`unzip -q -o ${archivePath} -d ${tempDir}`;
      }
    } else {
      await $`tar -xzf ${archivePath} -C ${tempDir}`;
    }

    // 移动二进制文件
    const folderName = target.filename.replace('.tar.gz', '').replace('.zip', '');
    const sourceBin = path.join(tempDir, folderName, target.binName);
    const destBin = path.join(targetDir, target.binName);

    if (await fs.pathExists(sourceBin)) {
      await fs.move(sourceBin, destBin, { overwrite: true });
    } else {
      echo(chalk.yellow`🔍 Binary not found in expected subfolder, searching...`);
      const files = await glob(`**/${target.binName}`, { cwd: tempDir, absolute: true });
      if (files.length > 0) {
        await fs.move(files[0], destBin, { overwrite: true });
      } else {
        throw new Error(`Could not find ${target.binName} in extracted files.`);
      }
    }

    // 权限修复（非 Windows）
    if (os.platform() !== 'win32') {
      await fs.chmod(destBin, 0o755);
    }

    echo(chalk.green`✅ Success: ${destBin}`);
  } finally {
    // 清理临时文件
    await fs.remove(archivePath);
    await fs.remove(tempDir);
  }
}

// 主逻辑
const downloadAll = argv.all;
const targetPlatform = argv.platform;

if (downloadAll) {
  // 下载所有平台
  echo(chalk.cyan`🌐 Downloading uv binaries for ALL supported platforms...`);
  for (const id of Object.keys(TARGETS)) {
    await setupTarget(id);
  }
} else if (targetPlatform) {
  // 下载特定平台
  const targets = PLATFORM_GROUPS[targetPlatform];
  if (!targets) {
    echo(chalk.red`❌ Unknown platform: ${targetPlatform}`);
    echo(`Available platforms: ${Object.keys(PLATFORM_GROUPS).join(', ')}`);
    process.exit(1);
  }

  echo(chalk.cyan`🎯 Downloading uv binaries for platform: ${targetPlatform}`);
  echo(`   Architectures: ${targets.join(', ')}`);
  for (const id of targets) {
    await setupTarget(id);
  }
} else {
  // 下载当前系统
  const currentId = `${process.platform}-${process.arch}`;
  echo(chalk.cyan`💻 Detected system: ${currentId}`);

  if (TARGETS[currentId]) {
    await setupTarget(currentId);
  } else {
    echo(chalk.red`❌ Current system ${currentId} is not in the supported download list.`);
    echo(`Supported targets: ${Object.keys(TARGETS).join(', ')}`);
    echo(`\nTip: Use --platform=<platform> to download for a specific platform`);
    echo(`     Use --all to download for all platforms`);
    process.exit(1);
  }
}

echo(chalk.green`\n🎉 Done!`);
