#!/usr/bin/env zx

/**
 * download-bundled-ffmpeg.mjs
 *
 * 历史脚本：原统一下载 ffmpeg/ffprobe（assets/video.exe、assets/ffprobe.exe）。
 * 现已不再随应用分发 ffmpeg/ffprobe —— 运行时统一复用 Filee 转换内核引擎
 * （IDE 设置 → 工具 → 转换内核 中安装），或使用系统已安装的 ffmpeg。
 *
 * 本脚本仅保留仍需要随包分发的 Windows 依赖：
 *   ncmdump-go（输出为 assets/ncmdump-go.exe，网易云 NCM 解密工具）
 *
 * 数据源：ncmdump-go：taurusxin 官方 Gitea Releases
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

// 执行下载（ffmpeg/ffprobe 不再随包分发，运行时复用 Filee 转换内核或系统 ffmpeg）
echo(chalk.cyan`🚀 Downloading bundled ncmdump-go...`);
await setupNcmdump();
echo(chalk.green`✅ All binaries downloaded to ${OUTPUT_DIR}`);
