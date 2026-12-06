/**
 * binaryUnpacker — 二进制解包器
 *
 * 功能：
 * 1. 启动时将 bundled 二进制（rg）从打包资源目录解包到运行时目录
 * 2. 版本标记校验，避免重复解包
 * 3. 跨平台兼容
 *
 * 运行时目录：~/.yuan-platform/bin/
 * 打包资源目录：resources/binaries/<platform>/
 */
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { tmpdir } from 'os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';
import { getBinaryName, getBundledBinDir } from './binaryResolver';
import {
  getRuntimeBinDir,
  getMinGitDir,
  getMiseExecutablePath,
  getMiseNodeExecutablePath,
  getBinaryExecutionEnv,
  getBinaryIsolatedHomeEnv,
  MISE_NODE_VERSION,
} from './binaryEnv';

// 日志前缀
const LOG_PREFIX = '[BinaryManager]';

// Bundled 工具定义列表
// 与 download-binaries.js 的 TOOLS 定义保持一致
const BUNDLED_TOOLS: Array<{
  name: string;
  binaries: string[];
  versionFile: string;
  // info 资源位于 resources/bin/<platform>/（uv），缺省为 resources/binaries/<platform>/
  bundledBinDir?: boolean;
}> = [
  { name: 'rg', binaries: ['rg'], versionFile: '.rg-version' },
  // gh — GitHub CLI，builtin.github MCP server 执行依赖；win32 官方 zip（bin/gh.exe strip 平铺）
  { name: 'gh', binaries: ['gh'], versionFile: '.gh-version' },
  // mise — 编码 CLI 安装运行时，解包到运行时目录；win32 含 mise-shim.exe
  { name: 'mise', binaries: ['mise', 'mise-shim'], versionFile: '.mise-version' },
  // uv — pipx 后端托管 Python 供给（pythonRuntime），资源位于 resources/bin/<platform>/
  { name: 'uv', binaries: ['uv'], versionFile: '.uv-version', bundledBinDir: true },
  // MinGit — Windows 平台 git 生效路径（launcher 启动 PATH 尾部追加 cmd 目录，见 binaryEnv.getMinGitCmdDirIfExists）
  { name: 'mingit', binaries: ['git/cmd/git.exe'], versionFile: '.mingit-version' },
];

/**
 * 获取打包资源目录
 * 开发时：<projectRoot>/resources/binaries/<platform>/
 * 打包后：<resources>/binaries/<platform>/
 */
// 编译为 CJS 后 __filename 可用（jest 与 electron-vite 构建均满足），避免 import.meta 在 jest 下转译失败
const nodeRequire = createRequire(__filename);

/**
 * Electron app 最小访问器
 * Electron 环境返回真实 app（dev: getAppPath=项目根 / packaged: isPackaged=true）
 * 非 Electron（jest 单测）回退为 cwd（项目根），isPackaged=false
 */
function getElectronAppLike(): { isPackaged: boolean; getAppPath: () => string } {
  if (process.versions?.electron) {
    const { app } = nodeRequire('electron') as typeof import('electron');
    return { isPackaged: app.isPackaged, getAppPath: () => app.getAppPath() };
  }
  return { isPackaged: false, getAppPath: () => process.cwd() };
}

function getBundledDir(): string {
  const platformDir = `${process.platform}-${process.arch}`;
  const app = getElectronAppLike();
  // 打包环境：extraResources 将 resources/binaries → <resources>/binaries
  // win32 的 from 带尾斜杠会平铺内容（无 <platform> 子目录），优先 <platform> 子目录，缺失时回退平铺根目录
  if (app.isPackaged && process.resourcesPath) {
    const platformed = resolve(join(process.resourcesPath, 'binaries', platformDir));
    if (existsSync(platformed)) {
      return platformed;
    }
    const flat = resolve(join(process.resourcesPath, 'binaries'));
    if (existsSync(flat)) {
      return flat;
    }
  }
  // 开发/测试环境：项目根 resources/binaries
  // info `electron .` 直拉（非 electronmon/pnpm start）时 electron 侧 isPackaged 可能为 true 且
  // info getAppPath/resourcesPath 均落到 electron 安装目录，此时按 cwd（vite dev 从项目根启动）兜底
  const appPath = app.getAppPath();
  const platformedDev = resolve(join(appPath, 'resources', 'binaries', platformDir));
  if (existsSync(platformedDev)) {
    return platformedDev;
  }
  return resolve(join(process.cwd(), 'resources', 'binaries', platformDir));
}

/**
 * 读取版本标记文件
 */
function readVersionMarker(filePath: string): string | null {
  try {
    const content = readFileSync(filePath, 'utf-8').trim();
    return content || null;
  } catch {
    return null;
  }
}

// promisify 化的 execFile，用于异步执行 mise 命令
const execFileAsync = promisify(execFile);

// mise node 就绪 promise 单例，多个消费入口并发调用时共享同一下载任务
let miseNodeReadyPromise: Promise<void> | null = null;

// 等待 initBinaryManager 解包 mise.exe 的超时与轮询间隔
// 首次安装时 Gateway 自动启动（deploySkillsAndStartGateway）可能早于 initBinaryManager 完成，
// 消费入口在 mise.exe 尚缺时轮询等待其出现，避免误判"缺失"而跳过 node 下载
const MISE_BIN_WAIT_TIMEOUT_MS = 30_000;
const MISE_BIN_POLL_INTERVAL_MS = 250;

/**
 * 确保 mise node runtime 已安装（幂等单例）
 * 内置 node 移除后，OpenClaw 引擎启动/CLI 终端/ACP 会话均依赖 mise node，
 * 消费入口启动前 await 本函数，保证 node 下载完成后再启动 openclaw；
 * 下载失败或 mise 二进制缺失时重置单例允许下次重试，永不 reject，调用方自行判断 node 是否可用
 */
export function ensureMiseNodeReady(): Promise<void> {
  if (!miseNodeReadyPromise) {
    miseNodeReadyPromise = (async () => {
      try {
        if (existsSync(getMiseNodeExecutablePath())) {
          console.log(`${LOG_PREFIX} mise node ${MISE_NODE_VERSION} already installed`);
          return;
        }
        const miseBin = getMiseExecutablePath();
        if (!existsSync(miseBin)) {
          // 首次安装时 initBinaryManager 可能尚未解包 mise.exe，轮询等待其出现
          const deadline = Date.now() + MISE_BIN_WAIT_TIMEOUT_MS;
          while (!existsSync(miseBin) && Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, MISE_BIN_POLL_INTERVAL_MS));
          }
          if (!existsSync(miseBin)) {
            // 等待超时仍未解包：不缓存 resolved，允许 initBinaryManager 完成后的下次调用重试
            console.log(
              `${LOG_PREFIX} mise binary missing after wait, skip node runtime ensure`,
            );
            miseNodeReadyPromise = null;
            return;
          }
        }
        console.log(`${LOG_PREFIX} Installing mise node ${MISE_NODE_VERSION}...`);
        await execFileAsync(miseBin, ['use', '-g', `node@${MISE_NODE_VERSION}`], {
          cwd: tmpdir(),
          // 叠加隔离 HOME/XDG：node runtime 下载属安装类操作，防止读取用户凭证配置
          env: { ...process.env, ...getBinaryExecutionEnv(), ...getBinaryIsolatedHomeEnv() },
          timeout: 900_000,
          windowsHide: true,
        });
        console.log(`${LOG_PREFIX} mise node ${MISE_NODE_VERSION} installed`);
      } catch (err) {
        console.error(`${LOG_PREFIX} Failed to ensure mise node:`, err);
        // 下载失败时重置单例，允许下次调用重试
        miseNodeReadyPromise = null;
      }
    })();
  }
  return miseNodeReadyPromise;
}

/**
 * 初始化 BinaryManager
 * 将 bundled 二进制解包到运行时目录
 * 在应用启动时调用
 */
export async function initBinaryManager(): Promise<void> {
  const bundledDir = getBundledDir();
  const bundledBinDir = getBundledBinDir();
  const binDir = getRuntimeBinDir();

  if (existsSync(bundledDir) || existsSync(bundledBinDir)) {
    mkdirSync(binDir, { recursive: true });

    for (const tool of BUNDLED_TOOLS) {
      try {
        // info uv 资源位于 resources/bin/<platform>/，其余工具位于 resources/binaries/<platform>/
        const toolBundledDir = tool.bundledBinDir ? bundledBinDir : bundledDir;
        if (!existsSync(toolBundledDir)) {
          console.log(`${LOG_PREFIX} Bundled directory not found for ${tool.name}: ${toolBundledDir}, skipping`);
          continue;
        }
        const binaries = tool.binaries.map((bin) => getBinaryName(bin));
        const versionPath = join(toolBundledDir, tool.versionFile);
        const bundledVersion = readVersionMarker(versionPath);

        if (!bundledVersion) {
          console.log(`${LOG_PREFIX} Version marker missing for ${tool.name}: ${versionPath}, skipping`);
          continue;
        }

        // 检查是否已是最新版本（MinGit 解包到 mingit 子目录，版本标记落在子目录内）
        const destRoot = tool.name === 'mingit' ? getMinGitDir() : binDir;
        const installedVersion = readVersionMarker(join(destRoot, tool.versionFile));
        const allExist = binaries.every((bin) => existsSync(join(destRoot, bin)));

        if (allExist && bundledVersion === installedVersion) {
          console.log(`${LOG_PREFIX} ${tool.name} ${bundledVersion} already up to date`);
          continue;
        }

        // 解包二进制
        for (const bin of binaries) {
          const src = join(toolBundledDir, bin);
          const dest = join(destRoot, bin);

          if (!existsSync(src)) {
            console.log(`${LOG_PREFIX} Missing bundled binary for ${tool.name}: ${src}`);
            continue;
          }

          // 使用 .tmp 后缀然后 rename，避免 Windows 上文件被占用时的写入失败
          mkdirSync(join(dest, '..'), { recursive: true });
          const tmp = `${dest}.tmp-${process.pid}`;
          copyFileSync(src, tmp);
          if (process.platform !== 'win32') {
            chmodSync(tmp, 0o755);
          }
          rmSync(dest, { force: true });
          try {
            renameSync(tmp, dest);
          } catch {
            // rename 跨设备可能失败，使用 copy 替代
            copyFileSync(tmp, dest);
            rmSync(tmp, { force: true });
          }

          console.log(`${LOG_PREFIX} Extracted ${tool.name} binary to ${dest}`);
        }

        // 写入版本标记
        writeFileSync(join(destRoot, tool.versionFile), bundledVersion, 'utf-8');
        console.log(`${LOG_PREFIX} ${tool.name} ${bundledVersion} extracted successfully`);
      } catch (err) {
        console.error(`${LOG_PREFIX} Failed to extract ${tool.name}:`, err);
      }
    }
  } else {
    console.log(`${LOG_PREFIX} Bundled directories not found: ${bundledDir}, skipping extraction`);
  }

  // 内置 node 迁移到 mise 后，后台预热预装 node runtime（不阻塞启动；
  // openclaw 各消费入口启动前会 await ensureMiseNodeReady 等待下载完成）
  void ensureMiseNodeReady();
}

export default { initBinaryManager };