#!/usr/bin/env zx

import 'zx/globals';
import { fileURLToPath } from 'url';
import { createConnection } from 'net';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const ROOT_DIR = projectRoot;
const NODE_VERSION = '22.22.3';
const BASE_URL = `https://nodejs.org/dist/v${NODE_VERSION}`;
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

// 支持的目标平台
const TARGETS = {
  'win32-x64': {
    filename: `node-v${NODE_VERSION}-win-x64.zip`,
    sourceDir: `node-v${NODE_VERSION}-win-x64`,
  },
  'win32-arm64': {
    filename: `node-v${NODE_VERSION}-win-arm64.zip`,
    sourceDir: `node-v${NODE_VERSION}-win-arm64`,
  },
  'darwin-x64': {
    filename: `node-v${NODE_VERSION}-darwin-x64.tar.gz`,
    sourceDir: `node-v${NODE_VERSION}-darwin-x64`,
  },
  'darwin-arm64': {
    filename: `node-v${NODE_VERSION}-darwin-arm64.tar.gz`,
    sourceDir: `node-v${NODE_VERSION}-darwin-arm64`,
  },
  'linux-x64': {
    filename: `node-v${NODE_VERSION}-linux-x64.tar.gz`,
    sourceDir: `node-v${NODE_VERSION}-linux-x64`,
  },
  'linux-arm64': {
    filename: `node-v${NODE_VERSION}-linux-arm64.tar.gz`,
    sourceDir: `node-v${NODE_VERSION}-linux-arm64`,
  },
};

// 平台分组
const PLATFORM_GROUPS = {
  win: ['win32-x64', 'win32-arm64'],
  mac: ['darwin-x64', 'darwin-arm64'],
  linux: ['linux-x64', 'linux-arm64'],
};

// 下载并设置 Node.js 二进制文件
async function setupTarget(id) {
  const target = TARGETS[id];
  if (!target) {
    echo(chalk.yellow`⚠️ Target ${id} is not supported by this script.`);
    return;
  }

  const targetDir = path.join(OUTPUT_BASE, id);
  const tempDir = path.join(ROOT_DIR, 'temp_node_extract');
  const archivePath = path.join(ROOT_DIR, target.filename);
  const downloadUrl = `${BASE_URL}/${target.filename}`;

  echo(chalk.blue`\n📦 Setting up Node.js for ${id}...`);

  // 只删除目标二进制文件，不删除整个目录
  // 避免删除 uv.exe 或其他脚本放置的二进制文件
  const binName = os.platform() === 'win32' ? 'node.exe' : 'bin/node';
  const outputNode = path.join(targetDir, binName);
  if (await fs.pathExists(outputNode)) {
    await fs.remove(outputNode);
  }
  await fs.remove(tempDir);
  await fs.ensureDir(targetDir);
  await fs.ensureDir(tempDir);

  try {
    echo`⬇️ Downloading: ${downloadUrl}`;
    const { execSync } = await import('child_process');
    const proxyArg = useProxy ? `-x ${PROXY_URL}` : '';
    const cmd = `curl.exe ${proxyArg} -L -o ${archivePath} ${downloadUrl}`.trim().replace(/\s+/g, ' ');
    execSync(cmd, { stdio: 'inherit' });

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

    // 查找 node 二进制文件
    const expectedNode = path.join(tempDir, target.sourceDir, binName);
    if (await fs.pathExists(expectedNode)) {
      // 对于非 Windows，需要确保目标目录存在
      const targetBinDir = path.dirname(outputNode);
      await fs.ensureDir(targetBinDir);
      await fs.move(expectedNode, outputNode, { overwrite: true });
    } else {
      echo(chalk.yellow`🔍 node binary not found in expected directory, searching...`);
      const searchPattern = os.platform() === 'win32' ? '**/node.exe' : '**/bin/node';
      const files = await glob(searchPattern, { cwd: tempDir, absolute: true });
      if (files.length > 0) {
        const targetBinDir = path.dirname(outputNode);
        await fs.ensureDir(targetBinDir);
        await fs.move(files[0], outputNode, { overwrite: true });
      } else {
        throw new Error('Could not find node binary in extracted files.');
      }
    }

    // 权限修复（非 Windows）
    if (os.platform() !== 'win32') {
      await fs.chmod(outputNode, 0o755);
    }

    // 补全 npm 生态（npm/corepack 及命令入口）
    // 历史脚本仅提取 node 二进制，导致 openclaw 运行 npx/npm 时找不到 node 同目录的
    // node_modules/npm（报错 Cannot find module ...\node_modules\npm\bin\npm-prefix.js）
    const targetPlatform = id.split('-')[0];
    await copyNpmEcosystem(path.join(tempDir, target.sourceDir), targetDir, targetPlatform);

    echo(chalk.green`✅ Success: ${outputNode}`);
  } finally {
    await fs.remove(archivePath);
    await fs.remove(tempDir);
  }
}

// 需补全的 npm 生态包：npm 为 openclaw 硬依赖，corepack 用于 pnpm/yarn 解析
const NPM_PACKAGES = ['npm', 'corepack'];

/**
 * 补全 npm 生态（npm、corepack 包本体及命令入口 shim）
 *
 * Node 官方发行包除 node 二进制外还包含完整的 npm 与 corepack，但历史脚本仅提取了
 * node 二进制，导致打包后 bundled node 目录缺失 npm。openclaw 运行 npx/npm 时依赖
 * node 可执行文件同目录下的 node_modules/npm（见 openclaw exec.ts 与 runtime.ts），
 * 缺失即报错：Cannot find module ...\node_modules\npm\bin\npm-prefix.js。
 *
 * 按各平台 openclaw 的定位逻辑布局（选择性合并，保留 targetDir 中已有的 node.exe/uv.exe）：
 * - Windows    : 扁平布局（<targetDir>/node_modules/{npm,corepack}），匹配 exec.ts 的
 *                resolveNpmArgvForWindows（nodeDir/node_modules/npm/bin/npx-cli.js）
 * - macOS/Linux: 标准布局（<targetDir>/lib/node_modules/{npm,corepack}），匹配 runtime.ts
 *                的 defaultResolveNpmCliPath（dirname(execPath)/../lib/node_modules/npm）
 *
 * @param {string} sourceRoot 解压后的 Node 发行包根目录（含 node 二进制与 npm）
 * @param {string} targetDir 目标 bin 目录（resources/bin/<平台-架构>）
 * @param {string} targetPlatform 目标平台标识，取自 target id 前缀（win32/darwin/linux）
 */
async function copyNpmEcosystem(sourceRoot, targetDir, targetPlatform) {
  if (targetPlatform === 'win32') {
    // Windows 扁平布局：npm 与 node.exe 同级
    // 复制全部命令入口（.cmd 供 cmd.exe，无扩展名 shim 供 Git Bash/WSL 调用）
    for (const shim of ['npm.cmd', 'npx.cmd', 'npm', 'npx']) {
      const src = path.join(sourceRoot, shim);
      if (await fs.pathExists(src)) {
        await fs.copy(src, path.join(targetDir, shim), { overwrite: true });
      }
    }
    // 复制 node_modules 下的 npm、corepack 包本体（扁平布局）
    await copyNpmPackages(sourceRoot, targetDir, ['node_modules']);
  } else if (targetPlatform === 'darwin' || targetPlatform === 'linux') {
    // macOS/Linux 标准布局：npm 位于 lib/node_modules
    // 复制 lib/node_modules 下的 npm、corepack 包本体
    await copyNpmPackages(sourceRoot, targetDir, ['lib', 'node_modules']);
    // 复制 bin 下的 npm、npx POSIX 入口并赋予可执行权限
    for (const shim of ['npm', 'npx']) {
      const src = path.join(sourceRoot, 'bin', shim);
      if (await fs.pathExists(src)) {
        const dst = path.join(targetDir, 'bin', shim);
        await fs.copy(src, dst, { overwrite: true });
        await fs.chmod(dst, 0o755);
      }
    }
  } else {
    // 未预期平台直接报错，避免产出错误布局的包
    throw new Error(`Unsupported target platform for npm ecosystem: ${targetPlatform}`);
  }
}

/**
 * 复制 npm/corepack 包本体到目标目录的指定子路径
 *
 * npm 为 openclaw 硬依赖，源缺失视为 Node 发行包解压异常，直接报错（fail fast）；
 * corepack 非硬依赖，源缺失仅告警跳过。复制前先清理目标旧目录，保证幂等与完整更新。
 *
 * @param {string} sourceRoot Node 发行包根目录
 * @param {string} targetDir 目标 bin 目录
 * @param {string[]} subPathSegments 包所在的相对子路径段（win: ['node_modules']，unix: ['lib','node_modules']）
 */
async function copyNpmPackages(sourceRoot, targetDir, subPathSegments) {
  for (const pkg of NPM_PACKAGES) {
    const src = path.join(sourceRoot, ...subPathSegments, pkg);
    const dst = path.join(targetDir, ...subPathSegments, pkg);
    if (!await fs.pathExists(src)) {
      // npm 缺失属解压异常，必须中断；corepack 缺失仅告警
      if (pkg === 'npm') throw new Error(`npm package missing in Node distribution: ${src}`);
      echo(chalk.yellow`⚠️  ${pkg} missing in Node distribution, skipping: ${src}`);
      continue;
    }
    await fs.remove(dst);
    await fs.copy(src, dst, { overwrite: true });
  }
}

const downloadAll = argv.all;
const platform = argv.platform;

if (downloadAll) {
  echo(chalk.cyan`🌐 Downloading Node.js binaries for ALL supported platforms...`);
  for (const id of Object.keys(TARGETS)) {
    await setupTarget(id);
  }
} else if (platform) {
  const targets = PLATFORM_GROUPS[platform];
  if (!targets) {
    echo(chalk.red`❌ Unknown platform: ${platform}`);
    echo(`Available platforms: ${Object.keys(PLATFORM_GROUPS).join(', ')}`);
    process.exit(1);
  }
  echo(chalk.cyan`🎯 Downloading Node.js binaries for platform: ${platform}`);
  for (const id of targets) {
    await setupTarget(id);
  }
} else {
  const currentId = `${process.platform}-${process.arch}`;
  if (TARGETS[currentId]) {
    echo`Detected system: ${currentId}`;
    await setupTarget(currentId);
  } else {
    echo`Defaulting to current platform download`;
    await setupTarget(currentId);
  }
}

echo(chalk.green`\n🎉 Done!`);
