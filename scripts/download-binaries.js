/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * download-binaries.js
 *
 * 统一管理所有 bundled 二进制下载。
 * 合并了原有 download-bundled-uv.mjs 的功能。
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
const { pipeline } = require('stream');
const yauzl = require('yauzl');

// ── 版本定义 ─────────────────────────────────────────────────────────────────
const RG_VERSION = '14.1.1';
const UV_VERSION = '0.11.16';
const BUN_VERSION = '1.4.5';
const GH_VERSION = '2.106.1';

// ── URL 构建函数 ─────────────────────────────────────────────────────────────
function rgUrl(asset, ext) {
  return `https://github.com/BurntSushi/ripgrep/releases/download/${RG_VERSION}/ripgrep-${RG_VERSION}-${asset}.${ext}`;
}
function uvUrl(asset, ext) {
  return `https://github.com/astral-sh/uv/releases/download/${UV_VERSION}/${asset}.${ext}`;
}
function miseUrl(file) {
  return `https://github.com/jdx/mise/releases/download/v2026.7.14/${file}`;
}
function mingitUrl(asset) {
  return `https://github.com/git-for-windows/git/releases/download/v2.54.0.windows.1/${asset}`;
}
function ghUrl(asset) {
  return `https://github.com/cli/cli/releases/download/v${GH_VERSION}/${asset}`;
}
function bunUrl(asset) {
  // GitHub 直连慢时可设 YUAN_BUN_MIRROR=1 走 npmmirror 镜像（文件内容与官方一致，SHA 校验不变）
  if (process.env.YUAN_BUN_MIRROR === '1') {
    return `https://registry.npmmirror.com/-/binary/bun/bun-v${BUN_VERSION}/${asset}.zip`;
  }
  return `https://github.com/oven-sh/bun/releases/download/bun-v${BUN_VERSION}/${asset}.zip`;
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
    // bun — DSH 子进程执行器（dsh 0.1.2+ 预期 Bun 运行时），下载到 resources/binaries/<platform>/
    // info 1.4.x 为 Rust 重写版：修复 1.3.14（Zig 末代）被宿主 spawn 时的 Windows segfault（exit 3）
    name: 'bun',
    version: BUN_VERSION,
    versionFile: '.bun-version',
    enabled: true,
    packages: {
      'darwin-arm64': {
        url: bunUrl('bun-darwin-aarch64'),
        archive: 'zip',
        binaries: ['bun'],
        strip: 'bun-darwin-aarch64',
        sha256: 'b5d6bc2e13caf14e57c89661e89efd073ff16165b41bfe43882616410609cd10',
      },
      'darwin-x64': {
        url: bunUrl('bun-darwin-x64'),
        archive: 'zip',
        binaries: ['bun'],
        strip: 'bun-darwin-x64',
        sha256: 'a4972e778cce4b6a194d7d289f326aa61576d71d80b7a53e9da2f3739566e5fd',
      },
      'linux-arm64': {
        url: bunUrl('bun-linux-aarch64'),
        archive: 'zip',
        binaries: ['bun'],
        strip: 'bun-linux-aarch64',
        sha256: '18656a3bf0ea5641f5796ae4213b75255579a70a0fded2f337933785568cdf84',
      },
      'linux-x64': {
        url: bunUrl('bun-linux-x64'),
        archive: 'zip',
        binaries: ['bun'],
        strip: 'bun-linux-x64',
        sha256: '94559b3b528995a49452f9f2404cec74f2efd7d06e0a000a8cd214b02c3666eb',
      },
      'win32-x64': {
        url: bunUrl('bun-windows-x64'),
        archive: 'zip',
        binaries: ['bun.exe'],
        strip: 'bun-windows-x64',
        sha256: '815ab45ec7f549abf87e6869584b506eab088e24225683957b7e150b47d6de30',
      },
      'win32-arm64': {
        url: bunUrl('bun-windows-aarch64'),
        archive: 'zip',
        binaries: ['bun.exe'],
        strip: 'bun-windows-aarch64',
        sha256: '41f57d49c3c6811888d9633c569e40b4eb1f7e92b5e5336e3abd3af03187d77a',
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
        sha256: '2b25be1af546be330b340b0a76b99f989daa6d92678fdffb87438e661e9d88fb',
      },
      'darwin-x64': {
        url: uvUrl('uv-x86_64-apple-darwin', 'tar.gz'),
        archive: 'tar.gz',
        binaries: ['uv'],
        sha256: '6b91ae3de155f51bd1f5b74814821c79f016a176561f252cd9ddfb976939af2e',
      },
      'linux-arm64': {
        url: uvUrl('uv-aarch64-unknown-linux-gnu', 'tar.gz'),
        archive: 'tar.gz',
        binaries: ['uv'],
        sha256: '8c9d0f0ee98166ae6ab198747519ba6f25db29d185bd2ae5960ecebc91a5c22a',
      },
      'linux-x64': {
        url: uvUrl('uv-x86_64-unknown-linux-gnu', 'tar.gz'),
        archive: 'tar.gz',
        binaries: ['uv'],
        sha256: '74947fe2c03315cf07e82ab3acc703eddef01aba4d5232a98e4c6825ec116131',
      },
      'win32-x64': {
        url: uvUrl('uv-x86_64-pc-windows-msvc', 'zip'),
        archive: 'zip',
        binaries: ['uv.exe'],
        sha256: 'dd9d6d6554bfab265bfa98aa8e8a406c5c3a7b97582f93de1f4d48d9154a0395',
      },
      'win32-arm64': {
        url: uvUrl('uv-aarch64-pc-windows-msvc', 'zip'),
        archive: 'zip',
        binaries: ['uv.exe'],
        sha256: 'e4f8e70eb21f0f4efd2eeb159ab289f9a16057d59881a4475758be4ce39bc8c5',
      },
    },
  },
  {
    // mise — 编码 CLI 安装运行时，参与下载和打包校验
    name: 'mise',
    version: '2026.7.14',
    versionFile: '.mise-version',
    enabled: true,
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
  {
    // gh — GitHub CLI，builtin.github MCP server 的执行依赖；仅 Windows 官方 zip 发行
    // zip 内为 bin/gh.exe，strip 后平铺到 resources/binaries/<platform>/gh.exe
    name: 'gh',
    version: GH_VERSION,
    versionFile: '.gh-version',
    enabled: true,
    isWindowsOnly: true,
    packages: {
      'win32-x64': {
        url: ghUrl(`gh_${GH_VERSION}_windows_amd64.zip`),
        archive: 'zip',
        strip: 'bin',
        binaries: ['gh.exe'],
        // 官方 release API assets digest（sha256），镜像下载后同样校验
        sha256: '13a7ffb0aee8d0a172a6749916dd6d7b6b5013d4c3b08ef0533c6be769f61425',
      },
      'win32-arm64': {
        url: ghUrl(`gh_${GH_VERSION}_windows_arm64.zip`),
        archive: 'zip',
        strip: 'bin',
        binaries: ['gh.exe'],
        sha256: 'b52787c41fe94a0b38b33c703e24214fc74b05181f9f64d3c628e720e6867396',
      },
    },
  },
];

// ── 路径解析 ─────────────────────────────────────────────────────────────────
const SCRIPT_DIR = __dirname;
const PROJECT_ROOT = path.resolve(SCRIPT_DIR, '..');

/**
 * 获取工具的输出目录
 * uv → resources/bin/<platform>/
 * rg/mise/MinGit → resources/binaries/<platform>/
 */
function getToolOutputDir(tool, platformKey) {
  if (tool.name === 'uv') {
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
  const tempPath = `${dest}.download`;
  fs.rmSync(tempPath, { force: true });
  try {
    execFileSync('curl', ['-fSL', '--retry', '3', '-o', tempPath, url], { stdio: 'inherit' });
    fs.renameSync(tempPath, dest);
  } catch (error) {
    fs.rmSync(tempPath, { force: true });
    throw error;
  }
}

function ensureArchive(url, archivePath, expectedSha) {
  if (fs.existsSync(archivePath)) {
    try {
      verifyHash(archivePath, expectedSha);
      console.log(`  Reusing cached archive: ${archivePath}`);
      return;
    } catch (error) {
      console.warn(`  Cached archive invalid, re-downloading: ${error.message}`);
    }
  }
  download(url, archivePath);
  verifyHash(archivePath, expectedSha);
}

/**
 * 使用 JS 解压 zip，避免依赖 PowerShell Expand-Archive 或系统 unzip。
 * @param {string} archivePath zip 文件路径
 * @param {string} outputDir 输出目录
 * @returns {Promise<void>} 解压完成
 */
function extractZipArchive(archivePath, outputDir) {
  return new Promise((resolve, reject) => {
    yauzl.open(archivePath, { lazyEntries: true }, (openError, zipFile) => {
      if (openError || !zipFile) {
        reject(openError || new Error(`Cannot open zip: ${archivePath}`));
        return;
      }

      let settled = false;
      const fail = (error) => {
        if (settled) return;
        settled = true;
        zipFile.close();
        reject(error);
      };
      const readNext = () => {
        if (!settled) zipFile.readEntry();
      };

      zipFile.on('error', fail);
      zipFile.on('end', () => {
        if (settled) return;
        settled = true;
        resolve();
      });
      zipFile.on('entry', (entry) => {
        const entryName = entry.fileName.replace(/\\/g, '/');
        const normalized = path.posix.normalize(entryName);
        const outputRoot = path.resolve(outputDir);
        const targetPath = path.resolve(outputRoot, normalized);
        const isOutside =
          normalized === '..' ||
          normalized.startsWith('../') ||
          path.posix.isAbsolute(normalized) ||
          (targetPath !== outputRoot && !targetPath.startsWith(`${outputRoot}${path.sep}`));

        if (isOutside) {
          fail(new Error(`Zip entry escapes output directory: ${entry.fileName}`));
          return;
        }

        const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
        if (mode === 0o120000) {
          fail(new Error(`Zip symbolic link is not supported: ${entry.fileName}`));
          return;
        }

        if (entryName.endsWith('/')) {
          fs.mkdirSync(targetPath, { recursive: true });
          readNext();
          return;
        }

        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        zipFile.openReadStream(entry, (streamError, readStream) => {
          if (streamError || !readStream) {
            fail(streamError || new Error(`Cannot read zip entry: ${entry.fileName}`));
            return;
          }
          pipeline(readStream, fs.createWriteStream(targetPath), (pipelineError) => {
            if (pipelineError) {
              fail(pipelineError);
              return;
            }
            readNext();
          });
        });
      });

      readNext();
    });
  });
}

async function extractZip(archivePath, outputDir, pkg) {
  const tmpExtract = path.join(outputDir, '__extract_tmp');
  fs.rmSync(tmpExtract, { recursive: true, force: true });
  fs.mkdirSync(tmpExtract, { recursive: true });
  try {
    await extractZipArchive(archivePath, tmpExtract);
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
}

async function extractZipTree(archivePath, outputDir, pkg) {
  const destDir = path.join(outputDir, pkg.dir);
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });
  await extractZipArchive(archivePath, destDir);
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

async function extract(archivePath, archiveType, outputDir, pkg) {
  if (archiveType === 'zip') {
    await extractZip(archivePath, outputDir, pkg);
  } else if (archiveType === 'zip-tree') {
    await extractZipTree(archivePath, outputDir, pkg);
  } else if (archiveType === 'tar.gz') {
    extractTarGz(archivePath, outputDir, pkg);
  }
}

// ── 下载工具 ─────────────────────────────────────────────────────────────────
async function downloadTool(tool, platformKey, outputDir) {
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
    if (fs.existsSync(binaryPaths[0])) {
      try {
        verifyHash(binaryPaths[0], pkg.sha256);
        console.log(`  Reusing cached binary: ${binaryPaths[0]}`);
      } catch (error) {
        console.warn(`  Cached binary invalid, re-downloading: ${error.message}`);
        download(pkg.url, binaryPaths[0]);
        verifyHash(binaryPaths[0], pkg.sha256);
      }
    } else {
      download(pkg.url, binaryPaths[0]);
      verifyHash(binaryPaths[0], pkg.sha256);
    }
  } else {
    const ext = pkg.archive === 'tar.gz' ? 'tar.gz' : 'zip';
    const archivePath = path.join(outputDir, `${tool.name}.${ext}`);
    ensureArchive(pkg.url, archivePath, pkg.sha256);
    await extract(archivePath, pkg.archive, outputDir, pkg);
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
}

// ── 按平台下载入口 ─────────────────────────────────────────────────────────────
/**
 * 下载指定平台+架构的全部启用工具二进制。
 * 每个工具已安装且版本一致时自动跳过（见 downloadTool 的 isUpToDate 检查）。
 * 任一工具下载失败时聚合记录，全部尝试完成后统一抛出，便于调用方感知失败。
 * 供 CLI 主入口与 before-pack.cjs 自动补齐共用。
 */
async function downloadForPlatform(platform, arch) {
  const platformKey = `${platform}-${arch}`;
  const failures = [];

  for (const tool of TOOLS) {
    if (!tool.enabled) {
      console.log(`[${tool.name}] Disabled, skipping download`);
      continue;
    }
    const outputDir = getToolOutputDir(tool, platformKey);
    try {
      await downloadTool(tool, platformKey, outputDir);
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
async function main() {
  const platform = process.argv[2] || process.platform;
  const arch = process.argv[3] || process.arch;
  const platformKey = `${platform}-${arch}`;

  console.log(`Downloading binaries for ${platformKey}...`);

  try {
    await downloadForPlatform(platform, arch);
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

module.exports = { verifyBundledBinaries, downloadForPlatform, extractZipArchive, TOOLS };

// Only auto-download when run directly
if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error('Failed to download binaries:', error.message);
    process.exit(1);
  }
}
