// info 编码 CLI 安装/卸载/版本检测（mise 托管：隔离环境 ~/.yuan-platform/bin/mise）
// info 版本检测不再执行 <bin> --version，改为 mise ls --json 查询 active 版本（事实源为 mise installs）

import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { tmpdir } from 'node:os';
import {
  existsSync,
  copyFileSync,
  createWriteStream,
  cpSync,
  linkSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
} from 'node:fs';
import { get as httpsGet } from 'node:https';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import { join } from 'node:path';
import type { CodeCliToolPreset } from '../../../../shared/types/codeCli';
import type { BinaryInstallSettings } from '../../../../shared/types/binary';
import { BINARY_INSTALL_PREFERENCE_KEY } from '../../../../shared/data/presets/binaryTools';
import { AIControlModel } from '../../nodeServer/store/ai/control';
import { isInChina } from '../inference/regionUtils';
import { resolveDownloadProxy, resolveDownloadProxyEnvOverrides } from '../core/downloadProxyStore';
import { resolveDownloadProxyFetch } from '../core/downloadProxyFetch';
import { downloadToFile as downloadFileWithResume } from '../inference/resilientDownload';
import { findRuntimeDependents } from '../../binary/depsModel';
import {
  getMiseExecutablePath,
  getBinaryExecutionEnv,
  getBinaryIsolatedHomeEnv,
  getMiseShimsDir,
  getMiseBinDir,
  getMiseNodeExecutablePath,
  getMiseNodeBinDir,
  getMiseInstallsDir,
  ensureMiseShimHost,
  dedupePathSegments,
  MISE_NODE_VERSION,
} from '../../binary/binaryEnv';

// info 输出缓冲区上限（mise install 下载/编译日志可能远超默认 1MB）
const MAX_BUFFER = 16 * 1024 * 1024;

// info 安装/卸载超时（15min）：claude-code/codex 等大包 + runtime 首次下载常超 2min，
const INSTALL_TIMEOUT_MS = 900_000;
// info 查询类命令超时（mise ls / mise latest）
const QUERY_TIMEOUT_MS = 120_000;

// info mise 自动安装的 node runtime（npm backend 解释器，随首次安装一并下载）
// info 与内置绑定 node 同版本（binaryEnv.MISE_NODE_VERSION），平台内版本统一
const NODE_RUNTIME = `node@${MISE_NODE_VERSION}`;

// info mise 子进程白名单透传（MISE_PASSTHROUGH_ENV）
// info 故意排除认证 token（GITHUB_TOKEN/GH_TOKEN/NPM_TOKEN 等）：
// info 安装失败时 mise 错误输出会进入渲染可见日志与磁盘日志，透传 token 会造成泄漏
const MISE_PASSTHROUGH_ENV = [
  'PATH',
  'SystemRoot',
  'WINDIR',
  'ComSpec',
  'PATHEXT',
  'TMPDIR',
  'TMP',
  'TEMP',
  'LANG',
  'LC_ALL',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'NO_PROXY',
  'http_proxy',
  'https_proxy',
  'all_proxy',
  'no_proxy',
  'NPM_CONFIG_REGISTRY',
  'PIP_INDEX_URL',
] as const;

// info 从主进程环境按白名单透传（仅透传已设置键）
function buildPassthroughEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of MISE_PASSTHROUGH_ENV) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  return env;
}

// info 归一化下载源 URL：trim → 校验 http/https → 去尾斜杠
// info 非法/空值返回空串（回退默认：镜像留空走自动选择，避免畸形 URL 破坏安装）
function normalizeInstallUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return '';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
  return url.toString().replace(/\/$/, '');
}

// info 读取用户二进制安装下载源设置（AIControl.feature.binary.install_settings）
// info 字段缺失/非法时回退默认：镜像留空（走自动选择），verifySignatures 默认 false
// info （默认不校验签名，保持现状——隔离 Windows 环境 aqua 签名校验常失败，仅显式开启才恢复校验）
// info 导出供 BinaryManager pipx 后端读取用户 pip index 配置
export function getBinaryInstallSettings(): BinaryInstallSettings {
  const raw = AIControlModel.query()[BINARY_INSTALL_PREFERENCE_KEY];
  return {
    npmRegistry: normalizeInstallUrl(
      typeof raw?.npmRegistry === 'string' ? raw.npmRegistry : '',
    ),
    githubMirror: normalizeInstallUrl(
      typeof raw?.githubMirror === 'string' ? raw.githubMirror : '',
    ),
    pipIndexUrl: normalizeInstallUrl(
      typeof raw?.pipIndexUrl === 'string' ? raw.pipIndexUrl : '',
    ),
    githubToken: typeof raw?.githubToken === 'string' ? raw.githubToken : '',
    verifySignatures: raw?.verifySignatures === true,
  };
}

// info pip index URL 转 pipx registry 格式（pipx backend 需要 `{}/` 后缀派生 UV_INDEX/PIP_INDEX_URL）
function toPipxRegistryUrl(indexUrl: string): string {
  return `${indexUrl.replace(/\/+$/, '')}/{}/`;
}

// info 超时后杀整个进程树：POSIX 通过 detached 进程组，Windows 用 taskkill /T，避免 mise 子进程残留成孤儿
function killProcessTree(child: ChildProcess): void {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    try {
      // info 异步 error 事件（taskkill 缺失/启动失败）需显式监听，
      // info 否则成为未处理的 error 事件导致进程崩溃；超时场景尽力而为即可
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        windowsHide: true,
      }).on('error', () => undefined);
      return;
    } catch {
      // 回退到直接 kill
    }
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL');
      return;
    } catch {
      // 进程组不存在，回退到直接 kill
    }
  }
  try {
    child.kill('SIGKILL');
  } catch {
    // 进程已退出，忽略
  }
}

// info 追加输出并限制总长度，防止内存被无界撑爆
function appendOutput(acc: string, chunk: Buffer): string {
  if (acc.length >= MAX_BUFFER) return acc;
  return (acc + chunk.toString()).slice(0, MAX_BUFFER);
}

/**
 * 执行子进程（超时后杀整个进程树，返回 stdout）
 * 失败时以 stderr 摘要（或错误消息）抛出
 */
function runChild(
  file: string,
  args: string[],
  timeoutMs: number,
  env: Record<string, string | undefined>,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      shell: false,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      // info cwd 固定 tmpdir：防止主进程工作目录下的项目级 mise.toml 被误读
      cwd: tmpdir(),
      env,
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    // info 超时兜底：超时后杀整个进程树并拒绝（提示配置镜像）
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      killProcessTree(child);
      reject(
        new Error(
          `mise 命令执行超时（${timeoutMs / 1000}s），可能是网络较慢或正在下载运行时；可重试，或在「下载源设置」中配置国内镜像加速`,
        ),
      );
    }, timeoutMs);
    // info 统一结算：首个事件（错误/退出）到达时清理定时器并执行回调
    const settle = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout = appendOutput(stdout, chunk);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = appendOutput(stderr, chunk);
    });
    child.on('error', (error) => {
      settle(() => reject(error));
    });
    child.on('close', (code) => {
      settle(() => {
        if (code !== 0) {
          const detail = stderr.trim() || `进程退出码: ${code ?? 'unknown'}`;
          reject(new Error(detail));
          return;
        }
        resolve(stdout);
      });
    });
  });
}

/**
 * 构造 mise 隔离执行环境
 * 白名单透传用户 shell 环境（PATH/代理等，排除认证 token），叠加 MISE_* 隔离目录；
 * 注入用户配置/中国区兜底的 npm、pip 镜像与 GitHub 下载加速（MISE_URL_REPLACEMENTS）；
 * PATH 前置 mise shims 目录 + mise bin 目录，保证 shim 命中托管版本
 */
function buildMiseEnv(): Record<string, string | undefined> {
  const settings = getBinaryInstallSettings();
  const shimsDir = getMiseShimsDir();
  const miseBinDir = getMiseBinDir();
  const systemPath = process.env.PATH ?? '';
  const env: Record<string, string | undefined> = {
    // info 白名单透传用户 shell 环境（PATH/代理/registry 等，排除认证 token）
    ...buildPassthroughEnv(),
    ...getBinaryExecutionEnv(),
    // 叠加隔离 HOME/XDG：防止 mise 安装子进程读取用户 ~/.npmrc、~/.netrc 等凭证配置
    ...getBinaryIsolatedHomeEnv(),
    // info PATH：mise shims（CLI shim）→ mise bin 目录（shim 解析真实二进制需定位 mise 本体）→ 系统 PATH
    PATH: [shimsDir, miseBinDir, systemPath]
      .filter(Boolean)
      .join(process.platform === 'win32' ? ';' : ':'),
  };
  // info 本地下载代理：设置页开启或环境变量链解析出的代理覆盖 ambient 代理值
  Object.assign(env, resolveDownloadProxyEnvOverrides());
  // info 用户显式配置的 npm registry（最高优先级，覆盖 ambient）
  if (settings.npmRegistry) {
    env.NPM_CONFIG_REGISTRY = settings.npmRegistry;
    env.npm_config_registry = settings.npmRegistry;
  }
  // info 用户显式配置的 pip index（覆盖 ambient，同时派生 pipx registry URL）
  if (settings.pipIndexUrl) {
    env.PIP_INDEX_URL = settings.pipIndexUrl;
    env.MISE_PIPX_REGISTRY_URL = toPipxRegistryUrl(settings.pipIndexUrl);
  }
  // info GitHub token（仅显式配置注入，提升 releases API 限额；不透传 ambient token）
  if (settings.githubToken) {
    env.GITHUB_TOKEN = settings.githubToken;
  }
  // info GitHub releases 下载镜像（MISE_URL_REPLACEMENTS 前缀替换下载地址，API 仍直连）
  if (settings.githubMirror) {
    env.MISE_URL_REPLACEMENTS = JSON.stringify({
      'https://github.com': `${settings.githubMirror}/https://github.com`,
    });
  }
  // info 签名校验关闭时（默认）：禁用 aqua 签名验证（隔离 Windows 环境 TUF/Sigstore 常校验失败）
  // info 用户开启校验（verifySignatures=true）则不注入，恢复 aqua 默认签名验证
  if (!settings.verifySignatures) {
    env.MISE_AQUA_COSIGN = 'false';
    env.MISE_AQUA_SLSA = 'false';
    env.MISE_AQUA_MINISIGN = 'false';
    env.MISE_AQUA_GITHUB_ATTESTATIONS = 'false';
  }
  // info 中国区自动兜底：npm 走 npmmirror、pip 走清华（仅当两者均未设置时）
  if (isInChina()) {
    if (!env.NPM_CONFIG_REGISTRY) {
      env.NPM_CONFIG_REGISTRY = 'https://registry.npmmirror.com';
      env.npm_config_registry = env.NPM_CONFIG_REGISTRY;
    }
    if (!env.PIP_INDEX_URL) {
      env.PIP_INDEX_URL = 'https://pypi.tuna.tsinghua.edu.cn/simple';
      env.MISE_PIPX_REGISTRY_URL = toPipxRegistryUrl(env.PIP_INDEX_URL);
    }
  }
  // info npm registry 为 npmmirror 时联动 node runtime 下载镜像
  if ((env.NPM_CONFIG_REGISTRY ?? '').includes('npmmirror')) {
    env.NODEJS_ORG_MIRROR = 'https://npmmirror.com/mirrors/node';
  }
  return env;
}

/**
 * 执行 mise 命令（隔离环境 + 超时）
 * 返回 stdout；失败以 stderr 摘要抛出。mise 二进制未就绪时抛出可读错误
 * info opts.includePrerelease：启用预发布版本（MISE_PRERELEASES=1，DSH 安装）
 * info opts.shellOutNpm：npm 包以 shell-out 包装（MISE_NPM_SHELL_OUT=1 + MISE_NPM_PACKAGE_MANAGER=npm）
 * info opts.prependPath：将指定目录前置到 PATH（shell-out 场景注入 node runtime bin）
 * info opts.extraEnv：附加子进程环境（pipx 后端注入 UV_PYTHON 解释器指定等，覆盖同名默认变量）
 */
export async function runMise(
  args: string[],
  opts?: {
    timeoutMs?: number;
    includePrerelease?: boolean;
    shellOutNpm?: boolean;
    prependPath?: string;
    extraEnv?: Record<string, string>;
  },
): Promise<string> {
  const miseBin = getMiseExecutablePath();
  if (!existsSync(miseBin)) {
    throw new Error('mise 运行时未就绪（bundled 二进制缺失），请重新安装应用');
  }
  // info Windows shim 宿主自愈：shims 目录缺 mise.exe 时原生 shim 全部失效，
  // info 幂等同步一次（内容一致跳过）；mise 命令会重建/校验 shim，入口处保证宿主在位
  ensureMiseShimHost();
  let env = buildMiseEnv();
  if (
    opts?.includePrerelease ||
    opts?.shellOutNpm ||
    opts?.prependPath ||
    opts?.extraEnv
  ) {
    env = { ...env };
    if (opts.includePrerelease) env.MISE_PRERELEASES = '1';
    if (opts.shellOutNpm) {
      env.MISE_NPM_SHELL_OUT = '1';
      env.MISE_NPM_PACKAGE_MANAGER = 'npm';
    }
    if (opts.prependPath) {
      const separator = process.platform === 'win32' ? ';' : ':';
      env.PATH = dedupePathSegments(
        [opts.prependPath, ...(env.PATH ?? '').split(separator)].join(
          separator,
        ),
      );
    }
    // info extraEnv 最后合并（最高优先级）：pipx 镜像重试链按次覆盖 PIP_INDEX_URL 等变量
    if (opts.extraEnv) {
      Object.assign(env, opts.extraEnv);
    }
  }
  return runChild(miseBin, args, opts?.timeoutMs ?? QUERY_TIMEOUT_MS, env);
}

/**
 * 将 npm 包 spec（`name` 或 `name@version`）转换为 mise 安装工具 spec
 * info registry（aqua）后端：以 preset.executable 为工具名，版本号从包 spec 尾部提取（无版本时 latest）
 * info npm 后端：保留 `npm:` 前缀（无版本号显式 `@latest`，requested 默认值）
 */
function toMiseToolSpec(pkgSpec: string, preset?: CodeCliToolPreset): string {
  const hasVersion = /@\d/.test(pkgSpec);
  if (preset?.install === 'registry') {
    const version = hasVersion
      ? pkgSpec.slice(pkgSpec.lastIndexOf('@') + 1)
      : 'latest';
    return `${preset.executable}@${version}`;
  }
  return hasVersion ? `npm:${pkgSpec}` : `npm:${pkgSpec}@latest`;
}

/**
 * 解析 mise ls --json 输出，返回 active 版本（无 active 时唯一 entry；空/异常返回 null）
 * 输出为 { backend: [{version, active?}] } 形式的映射，按相同展平逻辑
 */
function parseInstalledVersion(stdout: string): string | null {
  try {
    const parsed = JSON.parse(stdout) as Record<
      string,
      Array<{ version?: string; active?: boolean }>
    >;
    const entries = Object.values(parsed).flat();
    const active = entries.find((entry) => entry.active);
    const target = active ?? (entries.length === 1 ? entries[0] : undefined);
    return target?.version ?? null;
  } catch {
    return null;
  }
}

/**
 * shell-out 安装前置：确保 node runtime 已安装并返回其 bin 目录
 * info MISE_NPM_SHELL_OUT=1 时 mise 生成的 npm shim 依赖 PATH 中可用的 node/npm，
 * info 故需先将 runtime 单独就绪（prepareNpmRuntime 的 prependPath 语义）
 */
async function ensureNodeRuntimeForShellOut(): Promise<string> {
  if (!existsSync(getMiseNodeExecutablePath())) {
    await runMise(['use', '-g', '--pin', NODE_RUNTIME], {
      timeoutMs: INSTALL_TIMEOUT_MS,
    });
  }
  // info node/npm 同目录（win32 根目录，posix bin/），shell-out 包装器可同时解析两者
  return getMiseNodeBinDir();
}

/**
 * 安装/升级 CLI 工具（mise 托管）
 * pkg 支持 `name@version` 定向版本（未指定则 latest）
 * info preset.install === 'registry'：aqua 原生二进制安装（miseTool 为可执行名，无需 node runtime）
 * info preset.misePrerelease：安装预发布版本（--minimum-release-age 0s + MISE_PRERELEASES=1）
 * info preset.miseNpmShellOut：npm 包以 shell-out 包装，node runtime 单独就绪并前置 PATH
 */
export async function installPackage(
  pkg: string,
  preset?: CodeCliToolPreset,
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const toolSpec = toMiseToolSpec(pkg, preset);
    const includePrerelease = preset?.misePrerelease ?? false;
    const shellOutNpm = preset?.miseNpmShellOut ?? false;
    const isRegistry = preset?.install === 'registry';
    const releaseAgeArgs = includePrerelease
      ? ['--minimum-release-age', '0s']
      : [];
    // info shell-out 场景 runtime 不进 use 命令（与包分开处理），避免 npm 包装 shim 无法解析 node/npm
    // info registry（aqua）后端为原生二进制，同样无需 node runtime（避免下载无用 node）
    const runtimeBin = shellOutNpm
      ? await ensureNodeRuntimeForShellOut()
      : undefined;
    const runtimeArgs = !isRegistry && !shellOutNpm ? [NODE_RUNTIME] : [];
    await runMise(['use', '-g', ...releaseAgeArgs, ...runtimeArgs, toolSpec], {
      timeoutMs: INSTALL_TIMEOUT_MS,
      includePrerelease,
      shellOutNpm,
      prependPath: runtimeBin,
    });
    await runMise(['reshim'], { timeoutMs: INSTALL_TIMEOUT_MS });
    // info Windows shim 宿主同步：reshim 后 shims 目录可能缺 mise.exe，原生 shim 无法定位宿主
    ensureMiseShimHost();
    // info wrapper 的 bin 为 stub，需从 npm registry 下载平台原生二进制包（npmmirror 快源）解压覆盖
    if (preset?.npmNativeBinary) {
      await patchNpmNativeBinary(preset);
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, message: getErrorMessage(error) };
  }
}

// info 平台二进制包名后缀（claude-code 的 optionalDependencies 平台包按 平台-架构 命名，如 win32-x64）
function getNativeBinaryPlatformKey(): string {
  const platform =
    process.platform === 'win32'
      ? 'win32'
      : process.platform === 'darwin'
        ? 'darwin'
        : 'linux';
  const arch =
    process.arch === 'x64'
      ? 'x64'
      : process.arch === 'arm64'
        ? 'arm64'
        : process.arch;
  return `${platform}-${arch}`;
}

// info 下载文件到本地（跟随重定向，非 200 抛错）
async function downloadToFile(url: string, destPath: string): Promise<void> {
  // info Electron 运行时统一走下载中心/代理下载链路（含重试、镜像与续传）
  const inElectron = Boolean(
    (process as unknown as { versions?: { electron?: string } }).versions?.electron,
  );
  if (inElectron) {
    await downloadFileWithResume({ urls: [url], dest: destPath });
    return;
  }
  // info 纯 Node/测试环境保留原有 HTTPS 下载（测试可注入 https 桩）
  const proxy = resolveDownloadProxy();
  if (proxy.enabled && proxy.url) {
    const fetchImpl = await resolveDownloadProxyFetch(globalThis.fetch);
    const response = await fetchImpl(url);
    if (!response.ok || !response.body) {
      throw new Error(`平台二进制下载失败（HTTP ${response.status}）`);
    }
    const body = Readable.fromWeb(
      response.body as unknown as NodeWebReadableStream<Uint8Array>,
    );
    await pipeline(body, createWriteStream(destPath));
    return;
  }
  return new Promise((resolve, reject) => {
    const request = (currentUrl: string, redirects: number): void => {
      const req = httpsGet(currentUrl, (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          redirects < 5
        ) {
          res.resume();
          request(
            new URL(res.headers.location, currentUrl).toString(),
            redirects + 1,
          );
          return;
        }
        if (!res.statusCode || res.statusCode !== 200) {
          res.resume();
          reject(
            new Error(
              `平台二进制下载失败（HTTP ${res.statusCode ?? 'unknown'}）`,
            ),
          );
          return;
        }
        const file = createWriteStream(destPath);
        res.pipe(file);
        file.on('finish', () => {
          file.close(() => resolve());
        });
        file.on('error', (error) => {
          file.close(() => reject(error));
        });
      });
      req.on('error', reject);
    };
    request(url, 0);
  });
}

// info 解压 .tgz（Windows 自带 bsdtar，POSIX 自带 tar）
function extractTarGz(tgzPath: string, destDir: string): void {
  const result = spawnSync('tar', ['-xzf', tgzPath, '-C', destDir], {
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(
      `平台二进制解压失败：${(result.stderr ?? '').trim() || 'tar 解压异常'}`,
    );
  }
}

// info 从 npm registry 拉取包元数据 JSON（跟随重定向，用于解析平台二进制版本）
async function getRegistryJson(url: string): Promise<unknown> {
  // info 本地下载代理启用时走代理 fetch（与平台二进制下载同链路）
  const proxy = resolveDownloadProxy();
  if (proxy.enabled && proxy.url) {
    const fetchImpl = await resolveDownloadProxyFetch(globalThis.fetch);
    const response = await fetchImpl(url);
    if (!response.ok) {
      throw new Error(`registry 元数据请求失败（HTTP ${response.status}）`);
    }
    return response.json();
  }
  return new Promise((resolve, reject) => {
    const request = (currentUrl: string, redirects: number): void => {
      const req = httpsGet(currentUrl, (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          redirects < 5
        ) {
          res.resume();
          request(
            new URL(res.headers.location, currentUrl).toString(),
            redirects + 1,
          );
          return;
        }
        if (!res.statusCode || res.statusCode !== 200) {
          res.resume();
          reject(
            new Error(
              `registry 元数据请求失败（HTTP ${res.statusCode ?? 'unknown'}）`,
            ),
          );
          return;
        }
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          data += chunk;
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch {
            reject(new Error('registry 元数据解析失败'));
          }
        });
      });
      req.on('error', reject);
    };
    request(url, 0);
  });
}

/**
 * 解析平台原生二进制补装信息，兼容两种平台包发布形态：
 * info A. 独立平台包（claude-code）：optionalDependencies 值为纯版本号（如 "2.1.235"），平台包独立发布
 * info B. 主包 tag（codex）：optionalDependencies 值为 npm alias（如 "npm:@openai/codex@0.148.0-win32-x64"），
 * info    平台二进制作为主包的 tag 版本发布（含平台后缀），tarball 在主包名下
 * info 返回 tarball 下载地址与补装模式：bin（覆盖 wrapper bin）/ vendor（整体复制 vendor 目录）
 * info 平台版本解析优先按实际安装版本（mainVersion）命中元数据条目，保证 wrapper 与原生二进制版本一致，
 * info 避免 dist-tags.latest 漂移（registry 元数据更新后，旧版本安装被补装成新二进制）；
 * info 实际版本条目缺失时回退 latest，元数据查询失败则回退独立平台包形态（用主版本兜底）
 */
async function resolveNativeBinaryPatch(
  preset: CodeCliToolPreset,
  mainVersion: string,
  registry: string,
  platformKey: string,
): Promise<{ tarballUrl: string; mode: 'bin' | 'vendor' }> {
  const scope = preset.packageName.slice(0, preset.packageName.indexOf('/'));
  const name = preset.packageName.slice(preset.packageName.indexOf('/') + 1);
  const platformPkgName = `${name}-${platformKey}`;
  let platformSpec: unknown;
  try {
    const meta = (await getRegistryJson(`${registry}/${scope}/${name}`)) as {
      'dist-tags'?: Record<string, string>;
      versions?: Record<
        string,
        { optionalDependencies?: Record<string, string> }
      >;
    };
    // info 优先实际安装版本对应的元数据条目（采用 wrapper 版本），缺失时回退 dist-tags.latest
    const versionEntry =
      meta.versions?.[mainVersion] ??
      meta.versions?.[meta['dist-tags']?.latest ?? ''];
    platformSpec =
      versionEntry?.optionalDependencies?.[`${scope}/${platformPkgName}`];
  } catch {
    platformSpec = undefined;
  }
  if (typeof platformSpec === 'string' && platformSpec.startsWith('npm:')) {
    // info codex 形态：alias 尾部为平台版本（含平台后缀），tarball 在主包名下
    const platformVersion = platformSpec.slice(
      platformSpec.lastIndexOf('@') + 1,
    );
    return {
      tarballUrl: `${registry}/${scope}/${name}/-/${name}-${platformVersion}.tgz`,
      mode: 'vendor',
    };
  }
  // info claude 形态：平台包独立发布，tarball 在平台包名下（元数据缺失时用主版本兜底）
  const platformVersion =
    typeof platformSpec === 'string' ? platformSpec : mainVersion;
  return {
    tarballUrl: `${registry}/${scope}/${platformPkgName}/-/${platformPkgName}-${platformVersion}.tgz`,
    mode: 'bin',
  };
}

// info 在 vendor 目录内定位目标可执行文件（vendor/<triple>/bin/<executable>，triple 平台目录名不固定）
function findVendorExecutable(vendorDir: string, binName: string): string {
  const tripleDir = readdirSync(vendorDir, { withFileTypes: true }).find(
    (entry) => entry.isDirectory(),
  );
  if (!tripleDir) throw new Error(`vendor 目录结构异常：${vendorDir}`);
  const candidate = join(vendorDir, tripleDir.name, 'bin', binName);
  if (!existsSync(candidate)) {
    throw new Error(`vendor 内未找到原生二进制：${candidate}`);
  }
  return candidate;
}

/**
 * 将原生二进制暴露到 mise shim 目录。
 * mise 生成的 shim 默认按 Node 脚本执行 package.json bin，原生 .exe 会触发
 * ERR_UNKNOWN_FILE_EXTENSION；这里用硬链接替换 shim，跨卷失败时回退复制。
 */
function exposeNativeBinaryShim(binName: string, nativePath: string): void {
  const shimPath = join(getMiseShimsDir(), binName);
  try {
    rmSync(shimPath, { force: true });
    linkSync(nativePath, shimPath);
  } catch {
    copyFileSync(nativePath, shimPath);
  }
}

/**
 * npmNativeBinary 补装：npm 后端装完 wrapper 后，从 npm registry 下载平台原生二进制包，
 * 解压补全真实二进制（绕过 mise npm 后端 --ignore-scripts=true 跳过的 postinstall）
 * info 场景：claude-code/codex 的 aqua 定义指向 GitHub releases / GCS 直连极慢且镜像难以稳定覆盖；
 * info 平台二进制经 npmmirror 分发（实测远快于 GitHub 直连），且避免大文件走镜像代理卡死
 */
export async function patchNpmNativeBinary(
  preset: CodeCliToolPreset,
): Promise<void> {
  const version = await getInstalledVersion(preset);
  if (!version) throw new Error('安装完成但未检测到版本，无法补装原生二进制');
  const platformKey = getNativeBinaryPlatformKey();
  const binName =
    process.platform === 'win32'
      ? `${preset.executable}.exe`
      : preset.executable;
  // info wrapper 安装目录：installs/npm-<pkg>/<version>/node_modules/<pkg>（mise npm 后端目录命名规则）
  const installDirName = `npm-${preset.packageName.replace(/^@/, '').replace(/\//g, '-')}`;
  const wrapperDir = join(
    getMiseInstallsDir(),
    installDirName,
    version,
    'node_modules',
    preset.packageName,
  );
  const registry =
    getBinaryInstallSettings().npmRegistry || 'https://registry.npmmirror.com';
  // info 解析平台二进制发布形态（独立平台包 / 主包 tag），得出 tarball 与补装方式
  const patch = await resolveNativeBinaryPatch(
    preset,
    version,
    registry,
    platformKey,
  );
  // info 下载 + 解压平台包到临时目录，按形态补装
  const tempRoot = mkdtempSync(join(tmpdir(), 'yuan-cli-native-'));
  try {
    const tgzPath = join(tempRoot, 'pkg.tgz');
    await downloadToFile(patch.tarballUrl, tgzPath);
    extractTarGz(tgzPath, tempRoot);
    if (patch.mode === 'vendor') {
      // info codex 形态：整体复制 vendor 目录到 wrapper，stub 按 fallback 路径解析真实二进制
      const vendorSrc = join(tempRoot, 'package', 'vendor');
      if (!existsSync(vendorSrc))
        throw new Error(`平台包内未找到 vendor 目录：${vendorSrc}`);
      const vendorDest = join(wrapperDir, 'vendor');
      cpSync(vendorSrc, vendorDest, { recursive: true, force: true });
      // info 校验产物为真实二进制（wrapper stub 仅数百字节）
      const size = statSync(findVendorExecutable(vendorDest, binName)).size;
      if (size < 1024 * 1024)
        throw new Error(`原生二进制校验失败（大小异常 ${size} 字节）`);
      return;
    }
    // info claude 形态：复制原生二进制覆盖 wrapper bin
    const destPath = join(wrapperDir, 'bin', binName);
    if (!existsSync(destPath))
      throw new Error(`wrapper 安装目录异常：${destPath}`);
    const nativeBin = join(tempRoot, 'package', binName);
    if (!existsSync(nativeBin))
      throw new Error(`平台包内未找到原生二进制：${nativeBin}`);
    copyFileSync(nativeBin, destPath);
    const size = statSync(destPath).size;
    // info 校验产物为真实二进制（wrapper stub 仅数百字节）
    if (size < 1024 * 1024)
      throw new Error(`原生二进制校验失败（大小异常 ${size} 字节）`);
    // info mise shim 仍按 Node 脚本解析 bin，需替换为原生二进制入口
    exposeNativeBinaryShim(binName, destPath);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

/**
 * 卸载 CLI 工具（mise 托管）
 * info registry 后端同样以 preset.miseTool（可执行名）作为 spec
 */
export async function uninstallPackage(
  pkg: string,
  preset?: CodeCliToolPreset,
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const toolSpec = preset?.miseTool ?? `npm:${pkg}`;
    await runMise(['unuse', '-g', toolSpec], { timeoutMs: INSTALL_TIMEOUT_MS });
    await runMise(['uninstall', '--all', toolSpec], {
      timeoutMs: INSTALL_TIMEOUT_MS,
    });
    await runMise(['reshim'], { timeoutMs: INSTALL_TIMEOUT_MS });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: getErrorMessage(error) };
  }
}

/**
 * 获取已安装 CLI 的当前版本（mise ls --json 查询 active entry）
 * 未安装/查询失败返回 null（作为磁盘事实源：ensureToolInstalled 据此判断是否触发安装）
 */
export async function getInstalledVersion(
  preset: CodeCliToolPreset,
): Promise<string | null> {
  try {
    const stdout = await runMise(['ls', '--json', preset.miseTool]);
    return parseInstalledVersion(stdout);
  } catch {
    return null;
  }
}

// info 最新版本缓存：mise latest 为远程 registry 查询（慢且反复触发网络请求），TTL 10min
const LATEST_VERSION_TTL_MS = 10 * 60 * 1000;
const latestVersionCache = new Map<
  string,
  { version: string | null; expiresAt: number }
>();

// info 缓存键：包名 + 是否预发布（两条查询线分别缓存）
function latestVersionCacheKey(
  pkg: string,
  includePrerelease: boolean,
): string {
  return `${pkg}${includePrerelease ? '#prerelease' : ''}`;
}

/**
 * 失效指定包的最新版本缓存（安装/升级成功后调用，强制下次按需刷新）
 * info 版本查询按需策略：无缓存则实时查询 registry，命中缓存则免网络往返
 */
export function invalidateLatestVersionCache(pkg: string): void {
  latestVersionCache.delete(latestVersionCacheKey(pkg, false));
  latestVersionCache.delete(latestVersionCacheKey(pkg, true));
}

/**
 * 获取 CLI 工具最新版本（mise latest <tool>，120s 超时，TTL 10min 缓存）
 * info preset.misePrerelease：查询含预发布版本（--minimum-release-age 0s + MISE_PRERELEASES=1）
 * info registry（aqua）后端以可执行名查询 latest，npm 后端保留 npm: 前缀
 * info 失败不缓存 null：瞬时故障下次调用重试，避免缓存污染
 */
export async function getLatestVersion(
  pkg: string,
  preset?: CodeCliToolPreset,
): Promise<string | null> {
  const includePrerelease = preset?.misePrerelease ?? false;
  const cacheKey = latestVersionCacheKey(pkg, includePrerelease);
  const cached = latestVersionCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.version;
  try {
    const releaseAgeArgs = includePrerelease
      ? ['--minimum-release-age', '0s']
      : [];
    const toolSpec =
      preset?.install === 'registry' ? preset.executable : `npm:${pkg}`;
    const stdout = await runMise(['latest', ...releaseAgeArgs, toolSpec], {
      includePrerelease,
    });
    const version = stdout.trim() || null;
    latestVersionCache.set(cacheKey, {
      version,
      expiresAt: Date.now() + LATEST_VERSION_TTL_MS,
    });
    return version;
  } catch {
    return null;
  }
}

/**
 * 清理工具不再使用的旧版本安装（升级后回收磁盘空间，upgrade 配方）
 * info mise prune <tool>：仅保留当前 config 所需版本，删除其余废弃版本
 * info 容错：prune 失败不影响升级结果（GC 属尽力而为，由调用方吞错）
 */
export async function prunePackage(
  pkg: string,
  preset?: CodeCliToolPreset,
): Promise<void> {
  const toolSpec = preset?.miseTool ?? `npm:${pkg}`;
  await runMise(['prune', toolSpec], { timeoutMs: QUERY_TIMEOUT_MS });
}

/**
 * 卸载预检：扫描 mise 全量已安装工具，返回移除 packageName 后会被牵连的其他工具。
 * 依赖模型统一在 `binary/depsModel`（与 BinaryManager 依赖扫描同口径），本函数只做 mise 执行注入。
 * fail-closed 语义：扫描失败（命令失败/输出异常）直接抛错，调用方必须拒绝继续破坏性卸载。
 */
export async function findDependentPackages(
  packageName: string,
): Promise<string[]> {
  return findRuntimeDependents(packageName, (args) => runMise(args));
}

/**
 * 从异常中提取可展示的错误消息
 */
function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
