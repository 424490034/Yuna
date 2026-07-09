#!/usr/bin/env zx

/**
 * download-bundled-ffmpeg.mjs
 *
 * 统一下载 Windows 运行时依赖二进制：
 *   1. ffmpeg（输出为 assets/video.exe，沿用历史命名）
 *   2. ffprobe（输出为 assets/ffprobe.exe）
 *   3. ncmdump-go（输出为 assets/ncmdump-go.exe，网易云 NCM 解密工具）
 *
 * 数据源：
 *   - ffmpeg/ffprobe：BtbN/FFmpeg-Builds GitHub Releases（CI 访问 GitHub 快）
 *   - ncmdump-go：taurusxin 官方 Gitea Releases
 *
 * 修复了原 install:exe 的 bug：第三个 curl 把 ncmdump-go.exe 覆盖到了 video.exe。
 */

import 'zx/globals';
import { fileURLToPath } from 'url';
import { createConnection } from 'net';
import { execSync, execFileSync } from 'child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

// 项目根目录与输出目录
const ROOT_DIR = projectRoot;
const OUTPUT_DIR = path.join(ROOT_DIR, 'assets');

// ffmpeg 源：BtbN GitHub Releases 的 latest 稳定链接
// master-latest 永远指向最新 master 构建，保留 14 天，CI 每日重建
const FFMPEG_BASE_URL = 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest';
const FFMPEG_ARCHIVE = 'ffmpeg-master-latest-win64-gpl.zip';

// ncmdump-go 源：taurusxin 官方 Gitea Releases
const NCMDUMP_VERSION = '1.7.5';
const NCMDUMP_BASE_URL = `https://git.taurusxin.com/taurusxin/ncmdump-go/releases/download/v${NCMDUMP_VERSION}`;
const NCMDUMP_ARCHIVE = `ncmdump-go_windows_amd64_${NCMDUMP_VERSION}.zip`;

// 本地代理（仅开发环境使用，CI 直连）
const PROXY_HOST = '127.0.0.1';
const PROXY_PORT = 10808;
const PROXY_URL = `http://${PROXY_HOST}:${PROXY_PORT}`;

/**
 * 检测本地代理端口是否可用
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

/**
 * 下载文件（使用 curl，跨平台）
 * @param {string} downloadUrl - 下载地址
 * @param {string} archivePath - 本地保存路径
 */
function downloadArchive(downloadUrl, archivePath) {
  // Windows 用 curl.exe，Linux/macOS 用 curl
  const curlBin = process.platform === 'win32' ? 'curl.exe' : 'curl';
  const proxyArg = useProxy ? `-x ${PROXY_URL}` : '';
  const cmd = `${curlBin} ${proxyArg} -L -o ${archivePath} ${downloadUrl}`.trim().replace(/\s+/g, ' ');
  echo`⬇️ Downloading: ${downloadUrl}`;
  execSync(cmd, { stdio: 'inherit' });
}

/**
 * 解压 zip 到目标目录
 * Windows 使用 PowerShell，Linux/macOS 使用 unzip
 * @param {string} archivePath - 压缩包路径
 * @param {string} tempDir - 临时解压目录
 */
function extractZip(archivePath, tempDir) {
  echo`📂 Extracting: ${archivePath}`;
  if (process.platform === 'win32') {
    const psCommand = `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory('${archivePath.replace(/'/g, "''")}', '${tempDir.replace(/'/g, "''")}')`;
    execFileSync('powershell.exe', ['-NoProfile', '-Command', psCommand], { stdio: 'inherit' });
  } else {
    execSync(`unzip -q -o ${archivePath} -d ${tempDir}`, { stdio: 'inherit' });
  }
}

/**
 * 在解压目录中查找指定文件名
 * @param {string} dir - 搜索根目录
 * @param {string} filename - 目标文件名
 * @returns {Promise<string|null>} 找到的文件绝对路径，未找到返回 null
 */
async function findFile(dir, filename) {
  const files = await glob(`**/${filename}`, { cwd: dir, absolute: true });
  return files.length > 0 ? files[0] : null;
}

/**
 * 下载并安装 ffmpeg 与 ffprobe
 * 从 BtbN GitHub Releases 下载 win64 gpl 构建包，提取 ffmpeg.exe → video.exe，ffprobe.exe → ffprobe.exe
 */
async function setupFfmpeg() {
  echo(chalk.blue`📦 Setting up ffmpeg/ffprobe from BtbN...`);

  const archivePath = path.join(ROOT_DIR, FFMPEG_ARCHIVE);
  const tempDir = path.join(ROOT_DIR, 'temp_ffmpeg_extract');

  // 清理与准备
  await fs.remove(tempDir);
  await fs.ensureDir(tempDir);

  try {
    // 下载与解压
    downloadArchive(`${FFMPEG_BASE_URL}/${FFMPEG_ARCHIVE}`, archivePath);
    extractZip(archivePath, tempDir);

    // 查找 ffmpeg.exe 与 ffprobe.exe（位于 bin/ 子目录）
    const ffmpegSrc = await findFile(tempDir, 'ffmpeg.exe');
    const ffprobeSrc = await findFile(tempDir, 'ffprobe.exe');

    if (!ffmpegSrc) {
      throw new Error('ffmpeg.exe not found in extracted archive');
    }
    if (!ffprobeSrc) {
      throw new Error('ffprobe.exe not found in extracted archive');
    }

    // 复制到输出目录（ffmpeg 重命名为 video.exe，保持向后兼容）
    await fs.ensureDir(OUTPUT_DIR);
    await fs.move(ffmpegSrc, path.join(OUTPUT_DIR, 'video.exe'), { overwrite: true });
    echo(chalk.green`✅ ffmpeg → ${path.join(OUTPUT_DIR, 'video.exe')}`);

    await fs.move(ffprobeSrc, path.join(OUTPUT_DIR, 'ffprobe.exe'), { overwrite: true });
    echo(chalk.green`✅ ffprobe → ${path.join(OUTPUT_DIR, 'ffprobe.exe')}`);
  } finally {
    // 清理临时文件
    await fs.remove(archivePath);
    await fs.remove(tempDir);
  }
}

/**
 * 下载并安装 ncmdump-go（网易云 NCM 解密工具）
 * 从 taurusxin 官方 Gitea Releases 下载 Windows amd64 构建包
 */
async function setupNcmdump() {
  echo(chalk.blue`📦 Setting up ncmdump-go from taurusxin...`);

  const archivePath = path.join(ROOT_DIR, NCMDUMP_ARCHIVE);
  const tempDir = path.join(ROOT_DIR, 'temp_ncmdump_extract');

  // 清理与准备
  await fs.remove(tempDir);
  await fs.ensureDir(tempDir);

  try {
    // 下载与解压
    downloadArchive(`${NCMDUMP_BASE_URL}/${NCMDUMP_ARCHIVE}`, archivePath);
    extractZip(archivePath, tempDir);

    // 查找 ncmdump-go.exe（压缩包内文件名可能为 ncmdump-go.exe 或 ncmdump.exe）
    let binary = await findFile(tempDir, 'ncmdump-go.exe');
    if (!binary) {
      binary = await findFile(tempDir, 'ncmdump.exe');
    }
    if (!binary) {
      throw new Error('ncmdump-go.exe not found in extracted archive');
    }

    // 复制到输出目录
    await fs.ensureDir(OUTPUT_DIR);
    await fs.move(binary, path.join(OUTPUT_DIR, 'ncmdump-go.exe'), { overwrite: true });
    echo(chalk.green`✅ ncmdump-go → ${path.join(OUTPUT_DIR, 'ncmdump-go.exe')}`);
  } finally {
    // 清理临时文件
    await fs.remove(archivePath);
    await fs.remove(tempDir);
  }
}

// 执行下载
echo(chalk.cyan`🚀 Downloading bundled ffmpeg / ffprobe / ncmdump-go...`);
await setupFfmpeg();
await setupNcmdump();
echo(chalk.green`✅ All binaries downloaded to ${OUTPUT_DIR}`);

