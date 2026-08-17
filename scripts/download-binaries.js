/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * download-binaries.js
 *
 * 统一管理所有 bundled 二进制下载。
 * 合并了原有 download-bundled-uv.mjs、download-bundled-node.mjs 的功能。
 * 参考 Cherry Studio 的 scripts/download-binaries.js 实现。
 *
 * 用法：
 *   node scripts/download-binaries.js                    # 下载当前平台
 *   node scripts/download-binaries.js &lt;platform&gt; &lt;arch&gt;  # 下载指定平台（如 win32 x64）
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

// ── 版本定义 ─────────────────────────────────────────────────────────────────
const RG_VERSION = '14.1.1';
const UV_VERSION = '0.10.0';
const NODE_VERSION = '24.19.0';

// ── URL 构建函数 ─────────────────────────────────────────────────────────────
function rgUrl(asset, ext) {
  return `https://github.com/BurntSushi/ripgrep/releases/download/${RG_VERSION}/ripgrep-${RG_VERSION}-${asset}.${ext}`;
}
function uvUrl(asset, ext) {
  return `https://github.com/astral-sh/uv/releases/download/${UV_VERSION}/${asset}.${ext}`;
}
function nodeUrl(asset) {
  return `https://nodejs.org/dist/v${NODE_VERSION}/${asset}`;
}
function miseUrl(file) {
  return `https://github.com/jdx/mise/releases/download/v2026.7.14/${file}`;
}
function mingitUrl(asset) {
  return `https://github.com/git-for-windows/git/releases/download/v2.54.0.windows.1/${asset}`;
}

// ── 工具定义 ─────────────────────────────────────────────────────────────────
// enabled: true  = 参与下载和打包校验
// enabled: false = 预留配置，不参与下载，版本标记文件可手动创建以通过打包校验
const TOOLS = [
  {
    // rg — BinaryManager 管理，解包到运行时目录
    name: 'rg',
    version: RG_VERSION,
    versionFile: '.rg-version',
    enabled: true,
    outputDir: null, // 由下载函数动态计算
    packages: {
      'darwin-arm64': {
        url: rgUrl('aarch64-apple-darwin', 'tar.gz'),
        archive: 'tar.gz',
        binaries: ['rg'],
        sha256: '24ad76777745fbff131c8fbc466742b011f925bfa4fffa2ded6def23b5b937be',
      },
      'darwin-x64': {
        url: rgUrl('x86_64-apple-darwin', 'tar.gz'),
        archive: 'tar.gz',
        binaries: ['rg'],
        sha256: 'fc87e78f7cb3fea12d69072e7ef3b21509754717b746368fd40d88963630e2b3',
      },
      'linux-arm64': {
        url: rgUrl('aarch64-unknown-linux-gnu', 'tar.gz'),
        archive: 'tar.gz',
        binaries: ['rg'],
        sha256: 'c827481c4ff4ea10c9dc7a4022c8de5db34a5737cb74484d62eb94a95841ab2f',
      },
      'linux-x64': {
        url: rgUrl('x86_64-unknown-linux-musl', 'tar.gz'),
        archive: 'tar.gz',
        binaries: ['rg'],
        sha256: '4cf9f2741e6c465ffdb7c26f38056a59e2a2544b51f7cc128ef28337eeae4d8e',
      },
      'win32-x64': {
        url: rgUrl('x86_64-pc-windows-msvc', 'zip'),
        archive: 'zip',
        binaries: ['rg.exe'],
        strip: `ripgrep-${RG_VERSION}-x86_64-pc-windows-msvc`,
        sha256: 'd0f534024c42afd6cb4d38907c25cd2b249b79bbe6cc1dbee8e3e37c2b6e25a1',
      },
      'win32-arm64': {
        url: rgUrl('x86_64-pc-windows-msvc', 'zip'),
        archive: 'zip',
        binaries: ['rg.exe'],
        strip: `ripgrep-${RG_VERSION}-x86_64-pc-windows-msvc`,
        sha256: 'd0f534024c42afd6cb4d38907c25cd2b249b79bbe6cc1dbee8e3e37c2b6e25a1',
      },
    },
  },
  {
    // uv — 下载到 resources/bin/<platform>/，保持现有路径不变
    name: 'uv',
    version: UV_VERSION,
    versionFile: '.uv-version',
    enabled: true,
    packages: {
      'darwin-arm64': {
        url: uvUrl('uv-aarch64-apple-darwin', 'tar.gz'),
        archive: 'tar.gz',
        binaries: ['uv'],
        sha256: '82d4b99dc6ea686695b5ee142ceba03dd3e3eda2b414e94215ab7bce94972fbb',
      },
      'darwin-x64': {
        url: uvUrl('uv-x86_64-apple-darwin', 'tar.gz'),
        archive: 'tar.gz',
        binaries: ['uv'],
        sha256: '664aed584c276f8d79cdc3b7685cd48f5d64657bd6840b06b4b2b0db731b9c99',
      },
      'linux-arm64': {
        url: uvUrl('uv-aarch64-unknown-linux-gnu', 'tar.gz'),
        archive: 'tar.gz',
        binaries: ['uv'],
        sha256: 'c300afd5f2d31df039fe6a26a2d68a76b62832098c272a43e1e74ab9efd4fbd7',
      },
      'linux-x64': {
        url: uvUrl('uv-x86_64-unknown-linux-gnu', 'tar.gz'),
        archive: 'tar.gz',
        binaries: ['uv'],
        sha256: '230e328948c92dd1ebad83949c4d56e83813dfe9c6362a4c519e6a227973f1ae',
      },
      'win32-x64': {
        url: uvUrl('uv-x86_64-pc-windows-msvc', 'zip'),
        archive: 'zip',
        binaries: ['uv.exe'],
        sha256: '4037b444541f695cd2eb93188a9346de3e334af562381411deade0a31c7bf898',
      },
      'win32-arm64': {
        url: uvUrl('uv-aarch64-pc-windows-msvc', 'zip'),
        archive: 'zip',
        binaries: ['uv.exe'],
        sha256: '614dd3c409d7fb5a98b516d532c98db9b7799a23fb450150e3784338a9ebd903',
      },
    },
  },
  {
    // node — 下载到 resources/bin/<platform>/，保持现有路径不变
    name: 'node',
    version: NODE_VERSION,
    versionFile: '.node-version',
    enabled: true,
    packages: {
      'win32-x64': {
        url: nodeUrl(`node-v${NODE_VERSION}-win-x64.zip`),
        archive: 'zip',
        strip: `node-v${NODE_VERSION}-win-x64`,
        sourceDir: `node-v${NODE_VERSION}-win-x64`,
        binaries: ['node.exe'],
        sha256: '57f71ab3652e797d84acddc79c81cc9ff1c6ddb2a1974cdb83f00fee9bff4c73',
      },
      'win32-arm64': {
        url: nodeUrl(`node-v${NODE_VERSION}-win-arm64.zip`),
        archive: 'zip',
        strip: `node-v${NODE_VERSION}-win-arm64`,
        sourceDir: `node-v${NODE_VERSION}-win-arm64`,
        binaries: ['node.exe'],
        sha256: '8502f4a50b458d4cc38ed8f2001556c2cd239d464920f74017926ccb1e1c157f',
      },
      'darwin-x64': {
        url: nodeUrl(`node-v${NODE_VERSION}-darwin-x64.tar.gz`),
        archive: 'tar.gz',
        sourceDir: `node-v${NODE_VERSION}-darwin-x64`,
        binaries: ['bin/node'],
        sha256: 'd1b5e999db158c62fe8f7267a4476b035d8bd93b1a605bac24a3f0dd166e3316',
      },
      'darwin-arm64': {
        url: nodeUrl(`node-v${NODE_VERSION}-darwin-arm64.tar.gz`),
        archive: 'tar.gz',
        sourceDir: `node-v${NODE_VERSION}-darwin-arm64`,
        binaries: ['bin/node'],
        sha256: '8294b7aa9b03997481c06babf1e8b270c859358f27da57a11509afe537ac381d',
      },
      'linux-x64': {
        url: nodeUrl(`node-v${NODE_VERSION}-linux-x64.tar.gz`),
        archive: 'tar.gz',
        sourceDir: `node-v${NODE_VERSION}-linux-x64`,
        binaries: ['bin/node'],
        sha256: 'f625d97cd707df4ff96254916fbc5ff014f09c09effe5a1e0ca8f6d41a8789d4',
      },
      'linux-arm64': {
        url: nodeUrl(`node-v${NODE_VERSION}-linux-arm64.tar.gz`),
        archive: 'tar.gz',
        sourceDir: `node-v${NODE_VERSION}-linux-arm64`,
        binaries: ['bin/node'],
        sha256: 'd28c8a5bf0a808f0ed434a1dce8c54ae98f0371c0bd86ac58abc613f73e6643f',
      },
    },
  },
  {
    // mise — 预留，默认关闭下载
    name: 'mise',
    version: '2026.7.14',
    versionFile: '.mise-version',
    enabled: false,
    packages: {
      'darwin-arm64': {
        url: miseUrl('mise-v2026.7.14-macos-arm64'),
        archive: 'none',
        binaries: ['mise'],
        sha256: '082262daa1cd73e22f71272c574afda560c4fcf39852bc18884eae9e13cd5f2c',
      },
      'darwin-x64': {
        url: miseUrl('mise-v2026.7.14-macos-x64'),
        archive: 'none',
        binaries: ['mise'],
        sha256: '3a3cf40fd034f83bd5cdffd4d673d40b04a79d06affbd30e5fcc4f00ae0ac460',
      },
      'linux-x64': {
        url: miseUrl('mise-v2026.7.14-linux-x64'),
        archive: 'none',
        binaries: ['mise'],
        sha256: 'fc96308f4fa085d7359892ac6351ededb35ecfabf1ddc34f5757bc755a2af8a6',
      },
      'linux-arm64': {
        url: miseUrl('mise-v2026.7.14-linux-arm64'),
        archive: 'none',
        binaries: ['mise'],
        sha256: '94a01dd78c22819aa38f9ef6c0780f48d5160b7f1f557407d6d486667296be6d',
      },
      'win32-x64': {
        url: miseUrl('mise-v2026.7.14-windows-x64.zip'),
        archive: 'zip',
        binaries: ['mise.exe', 'mise-shim.exe'],
        strip: 'mise/bin',
        sha256: 'fdf01891877650bd0f30ff99e493d88f72423b280867ca44062ee2cecd75c78c',
      },
      'win32-arm64': {
        url: miseUrl('mise-v2026.7.14-windows-arm64.zip'),
        archive: 'zip',
        binaries: ['mise.exe', 'mise-shim.exe'],
        strip: 'mise/bin',
        sha256: '10627ebedc1e0a53fe669b9e93b1701975f0cba1165759bc270796a0de37b691',
      },
    },
  },
  {
    // MinGit — 预留，默认关闭下载，仅 Windows
    name: 'mingit',
    version: '2.54.0',
    versionFile: '.mingit-version',
    enabled: false,
    isWindowsOnly: true,
    packages: {
      'win32-x64': {
        url: mingitUrl('MinGit-2.54.0-64-bit.zip'),
        archive: 'zip-tree',
        dir: 'git',
        binaries: ['git/cmd/git.exe'],
        sha256: '04f937e1f0918b17b9be6f2294cb2bb66e96e1d9832d1c298e2de088a1d0e668',
      },
      'win32-arm64': {
        url: mingitUrl('MinGit-2.54.0-arm64.zip'),
        archive: 'zip-tree',
        dir: 'git',
        binaries: ['git/cmd/git.exe'],
        sha256: '68f6bdda5b58f4e40f431c0da48b05ba5596445314d5e491e7b4aebb1ec2e985',
      },
    },
  },
];

// ── 路径解析 ─────────────────────────────────────────────────────────────────
const SCRIPT_DIR = __dirname;
const PROJECT_ROOT = path.resolve(SCRIPT_DIR, '..');

/**
 * 获取工具的输出目录
 * rg/mise/MinGit → resources/binaries/<platform>/
 * uv/node → resources/bin/<platform>/
 */
function getToolOutputDir(tool, platformKey) {
  if (tool.name === 'uv' || tool.name === 'node') {
    return path.join(PROJECT_ROOT, 'resources', 'bin', platformKey);
  }
  // rg, mise, MinGit
  return path.join(PROJECT_ROOT, 'resources', 'binaries', platformKey);
}

// ── 核心工具函数 ─────────────────────────────────────────────────────────────
function verifyHash(filePath, expected) {
  const hash = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
  if (hash !== expected) {
    fs.unlinkSync(filePath);
    throw new Error(`SHA256 mismatch: expected ${expected}, got ${hash}`);
  }
}

function chmodExec(filePath) {
  if (process.platform !== 'win32') fs.chmodSync(filePath, 0o755);
}

function isUpToDate(binaryPaths, versionPath, expectedVersion) {
  if (!fs.existsSync(versionPath)) return false;
  if (binaryPaths.some((binaryPath) => !fs.existsSync(binaryPath))) return false;
  return fs.readFileSync(versionPath, 'utf8').trim() === expectedVersion;
}

function download(url, dest) {
  console.log(`  Downloading: ${url}`);
  execFileSync('curl', ['-fSL', '--retry', '3', '-o', dest, url], { stdio: 'inherit' });
}

function extractZip(archivePath, outputDir, pkg) {
  if (process.platform === 'win32') {
    const tmpExtract = path.join(outputDir, '__extract_tmp');
    fs.mkdirSync(tmpExtract, { recursive: true });
    try {
      execFileSync(
        'powershell',
        ['-NoProfile', '-Command', `Expand-Archive -Path '${archivePath}' -DestinationPath '${tmpExtract}' -Force`],
        { stdio: 'inherit' }
      );
      for (const b of pkg.binaries) {
        const src = pkg.strip ? path.join(tmpExtract, pkg.strip, b) : path.join(tmpExtract, b);
        const dest = path.join(outputDir, b);
        const destDir = path.dirname(dest);
        if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
        fs.copyFileSync(src, dest);
      }
    } finally {
      fs.rmSync(tmpExtract, { recursive: true, force: true });
    }
  } else {
    const globs = pkg.binaries.map((b) => (pkg.strip ? `${pkg.strip}/${b}` : b));
    execFileSync('unzip', ['-o', '-j', archivePath, ...globs, '-d', outputDir], { stdio: 'inherit' });
  }
}

function extractZipTree(archivePath, outputDir, pkg) {
  const destDir = path.join(outputDir, pkg.dir);
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });
  if (process.platform === 'win32') {
    execFileSync(
      'powershell',
      ['-NoProfile', '-Command', `Expand-Archive -Path '${archivePath}' -DestinationPath '${destDir}' -Force`],
      { stdio: 'inherit' }
    );
  } else {
    execFileSync('unzip', ['-o', '-q', archivePath, '-d', destDir], { stdio: 'inherit' });
  }
}

function extractTarGz(archivePath, outputDir, pkg) {
  const tmpExtract = path.join(outputDir, '__extract_tmp');
  fs.mkdirSync(tmpExtract, { recursive: true });
  try {
    execFileSync('tar', ['xzf', archivePath, '-C', tmpExtract, '--strip-components=1'], { stdio: 'inherit' });
    for (const b of pkg.binaries) {
      const src = path.join(tmpExtract, b);
      const dest = path.join(outputDir, b);
      const destDir = path.dirname(dest);
      if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
      fs.copyFileSync(src, dest);
    }
  } finally {
    fs.rmSync(tmpExtract, { recursive: true, force: true });
  }
}

function extract(archivePath, archiveType, outputDir, pkg) {
  if (archiveType === 'zip') {
    extractZip(archivePath, outputDir, pkg);
  } else if (archiveType === 'zip-tree') {
    extractZipTree(archivePath, outputDir, pkg);
  } else if (archiveType === 'tar.gz') {
    extractTarGz(archivePath, outputDir, pkg);
  }
}

// ── npm 生态补全（node 专属） ──────────────────────────────────────────────
const NPM_PACKAGES = ['npm', 'corepack'];

function copyNpmEcosystem(sourceRoot, targetDir, targetPlatform) {
  if (targetPlatform === 'win32') {
    for (const shim of ['npm.cmd', 'npx.cmd', 'npm', 'npx']) {
      const src = path.join(sourceRoot, shim);
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(targetDir, shim));
      }
    }
    copyNpmPackages(sourceRoot, targetDir, ['node_modules']);
  } else if (targetPlatform === 'darwin' || targetPlatform === 'linux') {
    copyNpmPackages(sourceRoot, targetDir, ['lib', 'node_modules']);
    for (const shim of ['npm', 'npx']) {
      const src = path.join(sourceRoot, 'bin', shim);
      if (fs.existsSync(src)) {
        const dst = path.join(targetDir, 'bin', shim);
        const dstDir = path.dirname(dst);
        if (!fs.existsSync(dstDir)) fs.mkdirSync(dstDir, { recursive: true });
        fs.copyFileSync(src, dst);
        fs.chmodSync(dst, 0o755);
      }
    }
  }
}

function copyNpmPackages(sourceRoot, targetDir, subPathSegments) {
  for (const pkg of NPM_PACKAGES) {
    const src = path.join(sourceRoot, ...subPathSegments, pkg);
    const dst = path.join(targetDir, ...subPathSegments, pkg);
    if (!fs.existsSync(src)) {
      if (pkg === 'npm') throw new Error(`npm package missing in Node distribution: ${src}`);
      console.warn(`  ⚠️  ${pkg} missing in Node distribution, skipping: ${src}`);
      continue;
    }
    fs.rmSync(dst, { recursive: true, force: true });
    fs.cpSync(src, dst, { recursive: true });
  }
}

// ── 下载工具 ─────────────────────────────────────────────────────────────────
function downloadTool(tool, platformKey, outputDir) {
  const pkg = tool.packages[platformKey];
  if (!pkg) {
    if (tool.enabled && !tool.isWindowsOnly) {
      throw new Error(`[${tool.name}] No binary for "${platformKey}". Add an entry to packages.`);
    }
    console.log(`[${tool.name}] No binary for "${platformKey}", skipping`);
    return;
  }

  const binaryPaths = pkg.binaries.map((binary) => path.join(outputDir, binary));
  const versionPath = path.join(path.dirname(binaryPaths[0]), tool.versionFile);

  if (isUpToDate(binaryPaths, versionPath, tool.version)) {
    for (const binaryPath of binaryPaths) chmodExec(binaryPath);
    console.log(`[${tool.name}] ${tool.version} already installed`);
    return;
  }

  // 确保输出目录存在
  fs.mkdirSync(outputDir, { recursive: true });

  if (pkg.archive === 'none') {
    download(pkg.url, binaryPaths[0]);
    verifyHash(binaryPaths[0], pkg.sha256);
  } else {
    const ext = pkg.archive === 'tar.gz' ? 'tar.gz' : 'zip';
    const archivePath = path.join(outputDir, `${tool.name}.${ext}`);
    download(pkg.url, archivePath);
    verifyHash(archivePath, pkg.sha256);
    extract(archivePath, pkg.archive, outputDir, pkg);
    fs.unlinkSync(archivePath);
  }

  for (const b of pkg.binaries) {
    const fullPath = path.join(outputDir, b);
    chmodExec(fullPath);
  }

  // 写入版本标记文件
  const versionFileDir = path.dirname(path.join(outputDir, pkg.binaries[0]));
  fs.writeFileSync(path.join(versionFileDir, tool.versionFile), tool.version, 'utf8');

  console.log(`[${tool.name}] Installed ${pkg.binaries.join(', ')} ${tool.version}`);

  // node 额外补全 npm 生态
  if (tool.name === 'node' && pkg.sourceDir) {
    // 需要重新下载并解压 node 发行包，以获取 npm 生态文件
    // 由于 extract 只提取了二进制，需要另做处理
    const ext = pkg.archive === 'tar.gz' ? 'tar.gz' : 'zip';
    const archivePath = path.join(outputDir, `${tool.name}-full.${ext}`);
    download(pkg.url, archivePath);

    const tmpExtract = path.join(outputDir, '__npm_extract_tmp');
    fs.mkdirSync(tmpExtract, { recursive: true });
    try {
      if (pkg.archive === 'zip') {
        if (process.platform === 'win32') {
          execFileSync(
            'powershell',
            ['-NoProfile', '-Command', `Expand-Archive -Path '${archivePath}' -DestinationPath '${tmpExtract}' -Force`],
            { stdio: 'inherit' }
          );
        } else {
          execFileSync('unzip', ['-o', '-q', archivePath, '-d', tmpExtract], { stdio: 'inherit' });
        }
      } else {
        execFileSync('tar', ['xzf', archivePath, '-C', tmpExtract], { stdio: 'inherit' });
      }

      const sourceRoot = path.join(tmpExtract, pkg.sourceDir);
      const platformName = platformKey.split('-')[0];
      copyNpmEcosystem(sourceRoot, outputDir, platformName);
    } finally {
      fs.rmSync(tmpExtract, { recursive: true, force: true });
      fs.unlinkSync(archivePath);
    }
  }
}

// ── 按平台下载入口 ─────────────────────────────────────────────────────────────
/**
 * 下载指定平台+架构的全部启用工具二进制。
 * 每个工具已安装且版本一致时自动跳过（见 downloadTool 的 isUpToDate 检查）。
 * 任一工具下载失败时聚合记录，全部尝试完成后统一抛出，便于调用方感知失败。
 * 供 CLI 主入口与 before-pack.cjs 自动补齐共用。
 */
function downloadForPlatform(platform, arch) {
  const platformKey = `${platform}-${arch}`;
  const failures = [];

  for (const tool of TOOLS) {
    if (!tool.enabled) {
      console.log(`[${tool.name}] Disabled, skipping download`);
      continue;
    }
    const outputDir = getToolOutputDir(tool, platformKey);
    try {
      downloadTool(tool, platformKey, outputDir);
    } catch (error) {
      console.error(`[${tool.name}] Download failed: ${error.message}`);
      failures.push(`${tool.name} (${error.message})`);
    }
  }

  if (failures.length > 0) {
    throw new Error(`Binary download failed for ${platformKey}: ${failures.join('; ')}`);
  }
}

// ── 主入口 ────────────────────────────────────────────────────────────────────
function main() {
  const platform = process.argv[2] || process.platform;
  const arch = process.argv[3] || process.arch;
  const platformKey = `${platform}-${arch}`;

  console.log(`Downloading binaries for ${platformKey}...`);

  try {
    downloadForPlatform(platform, arch);
    console.log('All binaries downloaded.');
  } catch (error) {
    console.error(`Download failed: ${error.message}`);
    process.exitCode = 1;
  }
}

// ── 打包校验 ───────────────────────────────────────────────────────────────────
/**
 * 校验所有 bundled 二进制在目标平台都存在
 * 在 before-pack.js 中调用，确保 release 构建不会携带不完整的二进制
 */
function verifyBundledBinaries(platform, arch, options = {}) {
  const { tools = TOOLS } = options;
  const platformKey = `${platform}-${arch}`;
  const missing = [];

  for (const tool of tools) {
    if (!tool.enabled) continue;
    const pkg = tool.packages[platformKey];
    if (!pkg) {
      if (!tool.isWindowsOnly) {
        missing.push(`${tool.name} (no package for ${platformKey})`);
      }
      continue;
    }
    const outputDir = getToolOutputDir(tool, platformKey);
    for (const binary of pkg.binaries) {
      if (!fs.existsSync(path.join(outputDir, binary))) {
        missing.push(path.join(platformKey, binary));
      }
    }
  }

  if (missing.length > 0) {
    throw new Error(`Bundled binaries missing after download for ${platformKey}:\n  ${missing.join('\n  ')}`);
  }
  console.log(`Verified all bundled binaries exist for ${platformKey}`);
}

module.exports = { verifyBundledBinaries, downloadForPlatform, TOOLS };

// Only auto-download when run directly
if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error('Failed to download binaries:', error.message);
    process.exit(1);
  }
}