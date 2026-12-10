/**
 * pluginNpmSource — npm registry / tgz 安装源解析与物化（保持一致官方 dsh 安装语义）。
 *
 * 解析规则：
 *   - `npm:` 前缀：显式 npm 包声明（`npm:name@version`）；
 *   - `https?://...*.tgz`：tarball 直链；
 *   - `name@version` / `@scope/name@version`（含版本）：registry 包；
 *   - 裸名（无版本）：返回 null，保持既有目录语义。
 *
 * 物化策略（下载前不执行任何包内脚本）：
 *   - tgz 直链走 fetch 通道直接下载（不经 shell，无命令拼接面）；
 *   - registry 包经 npm pack --ignore-scripts 拉取——内置 mise node 的 npm.exe
 *     优先直执行（平台内置工具链约定），系统 PATH 的 .cmd shim 兜底开 shell，
 *     spec 仅允许惰性字符白名单，镜像回退 npmmirror → npmjs；
 *   - 统一 tar 解包到临时目录，stageDir 即解包后的插件根。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

import { extract } from 'tar';

import { downloadFile, makeTempDir } from './marketplaceSources';
import { safeRemove } from './pluginFs';
import { resolvePluginToolchainCommand } from './pluginHostToolchain';

/** 与 pluginInstall.PLUGIN_INSTALL_CANCELLED 同值的取消错误码（避免模块环依赖） */
const INSTALL_CANCELLED = 'install-cancelled';

/** npm 镜像源（与 OnnxRuntimeBinaryService 的回退序一致） */
const NPM_REGISTRIES = ['https://registry.npmmirror.com', 'https://registry.npmjs.org'] as const;

/** npm pack 超时（毫秒，保持一致 pluginPackageManager 的 10 分钟） */
const NPM_PACK_TIMEOUT_MS = 10 * 60 * 1000;

/** 取消检查：已中止直接抛出统一错误码 */
function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error(INSTALL_CANCELLED);
  }
}

/**
 * 解析 npm 源声明；非 npm 形态返回 null（裸名保持目录语义）。
 *
 * @param source 原始 source 字符串
 * @returns npm spec；非 npm 形态 null
 */
export function parseNpmSpec(source: string): string | null {
  const trimmed = source.trim();
  // info 显式 npm: 前缀优先；缺地址视为声明不完整
  if (/^npm:/i.test(trimmed)) {
    const spec = trimmed.slice(4).trim();
    if (!spec) {
      throw new Error(`Plugin source "${trimmed}" is missing an npm package spec.`);
    }
    return spec;
  }
  // info tarball 直链识别在 http(s) Git 分支之前，避免被误判为远程 Git 源
  if (/^https?:\/\//i.test(trimmed) && /\.tgz(?:$|[?#])/i.test(trimmed)) {
    return trimmed;
  }
  // info 仅「含版本」形态视为 npm 包：裸名（无 @version）保持目录语义；排除 git@ 仓库形态
  if (/^(@[\w.-]+\/[\w.-]+|(?!git@)[\w][\w.-]*)@/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

/**
 * 校验 registry 包 spec 形态；非法返回错误消息。
 *
 * 白名单覆盖：名称（含 scope）、精确版本、`~`/`*` 波动版本；
 * 不含 cmd 元字符（% ^ ! & | < > 引号等），Windows shell 模式下无命令拼接面。
 *
 * @param spec npm 包 spec
 * @returns 错误消息；合法 null
 */
export function registrySpecError(spec: string): string | null {
  if (!/^(@[\w.-]+\/)?[\w.-]+(@[\w.~*+-]+)?$/.test(spec)) {
    return `npm 源 spec 非普通包声明（仅支持 name[@version]）：${spec}`;
  }
  return null;
}

/** npm pack 单次执行结果 */
interface NpmPackAttempt {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/** 执行 npm pack（内置 mise node 的 npm.exe 优先直执行；系统 .cmd 兜底开 shell；spec 经惰性字符白名单校验） */
async function runNpmPack(args: string[]): Promise<NpmPackAttempt> {
  const toolchain = await resolvePluginToolchainCommand('npm');
  return new Promise((resolve) => {
    execFile(
      toolchain.command,
      args,
      {
        timeout: NPM_PACK_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
        // info .cmd/.bat shim 必须 shell（Node ≥18.20 无 shell spawn .cmd 报 EINVAL）；
        // info mise node 发行（win32）的 npm 即为 .cmd 形态，内置命中同样走 shell
        shell: toolchain.requiresShell,
        encoding: 'utf8',
        env: { ...process.env, ...toolchain.env },
      },
      (error, stdout, stderr) => {
        resolve({
          exitCode: error && typeof error.code === 'number' ? error.code : error ? 1 : 0,
          stdout: String(stdout ?? ''),
          stderr: String(stderr ?? ''),
        });
      },
    );
  });
}

/** 从 pack 输出解析 tarball 文件名（--json 优先，解析失败回退目录探测） */
function resolvePackedTarballName(packDir: string, stdout: string): string | null {
  const trimmed = stdout.trim();
  if (trimmed) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const filename = (parsed[0] as { filename?: unknown } | undefined)?.filename;
        if (typeof filename === 'string' && filename.trim()) {
          return filename.trim();
        }
      }
    } catch {
      // info 非 JSON 输出回退目录探测
    }
  }
  const candidates = fs.readdirSync(packDir).filter((name) => name.endsWith('.tgz'));
  return candidates[0] ?? null;
}

/** npm 物化结果 */
export interface NpmMaterializeResult {
  /** 解包后的插件根目录（临时目录内） */
  stageDir: string;
  /** 清理临时产物 */
  cleanup: () => void;
  /** tarball 文件名（registry 包安装记录复现用；直链下载为 null） */
  tarballName: string | null;
}

/**
 * 把 npm 源物化为临时目录（下载/解包，不执行包内脚本）。
 *
 * @param spec npm spec（tgz 直链 URL 或 registry 包 `name@version`）
 * @param params 取消信号
 * @returns 解包目录与清理函数
 */
export async function materializeNpmPackageToTemp(
  spec: string,
  params: { signal?: AbortSignal } = {},
): Promise<NpmMaterializeResult> {
  const tempRoot = makeTempDir('yuna-plugin-npm');
  const cleanup = (): void => safeRemove(tempRoot);
  try {
    throwIfAborted(params.signal);
    const pkgDir = path.join(tempRoot, 'pkg');
    fs.mkdirSync(pkgDir, { recursive: true });
    let tarballName: string | null = null;

    if (/^https?:\/\//i.test(spec)) {
      // info tgz 直链：fetch 通道直接下载（不经 shell，无命令拼接面）
      tarballName = null;
      await downloadFile(spec, path.join(pkgDir, 'download.tgz'));
    } else {
      const specError = registrySpecError(spec);
      if (specError) {
        throw new Error(specError);
      }
      // info registry 包：npm pack（默认配置 → npmmirror → npmjs 镜像回退），--ignore-scripts 禁执行包内脚本
      const packDir = path.join(tempRoot, 'pack');
      fs.mkdirSync(packDir, { recursive: true });
      const attempts: string[][] = [
        ['pack', spec, '--pack-destination', packDir, '--json', '--ignore-scripts'],
        ...NPM_REGISTRIES.map(
          (registry): string[] => ['pack', spec, '--pack-destination', packDir, '--json', '--ignore-scripts', `--registry=${registry}`],
        ),
      ];
      let lastError: Error | null = null;
      const errorDigests: string[] = [];
      for (const args of attempts) {
        throwIfAborted(params.signal);
        const attempt = await runNpmPack(args);
        if (attempt.exitCode === 0) {
          tarballName = resolvePackedTarballName(packDir, attempt.stdout);
          break;
        }
        // info 多源尝试失败时聚合各源错误摘要行（npm error code/summary），避免
        //      warn 噪声淹没根因（404 = 包在该源不存在，是「包不存在」的强信号）
        errorDigests.push(
          attempt.stderr
            .split(/\r?\n/)
            .filter((line) => /^npm error/.test(line.trim()))
            .slice(0, 4)
            .join(' | ') || (attempt.stderr.trim().split(/\r?\n/)[0] ?? ''),
        );
        lastError = new Error(attempt.stderr.trim() || `npm pack ${spec} failed (exit ${attempt.exitCode}).`);
      }
      if (!tarballName) {
        // info 全源失败：404 类错误收敛为「包不存在」可读结论 + 各源摘要；其余原样透出
        const allNotFound = errorDigests.length > 0 && errorDigests.every((d) => /E404|Not found|not found/i.test(d));
        if (allNotFound) {
          throw new Error(
            `plugin-npm-package-not-found: ${spec}（npmmirror 与 npmjs 均无此包）| ${errorDigests.join(' | ')}`,
          );
        }
        throw lastError ?? new Error(`npm pack ${spec} produced no tarball.`);
      }
    }

    throwIfAborted(params.signal);
    // info strip:1 去掉 npm tarball 的 `package/` 根，解包内容即直接落在 pkgDir（stageDir = pkgDir）
    const stageDir = pkgDir;
    await extract({ file: tarballName ? path.join(tempRoot, 'pack', tarballName) : path.join(pkgDir, 'download.tgz'), cwd: pkgDir, strip: 1 });
    if (!fs.existsSync(path.join(stageDir, 'package.json')) && !fs.existsSync(path.join(stageDir, '.claude-plugin')) && !fs.existsSync(path.join(stageDir, '.codex-plugin'))) {
      // info 完整可安装性校验交给调用方管线；此处仅防御空解包
      throw new Error(`Plugin npm tarball extracted no package content: ${spec}`);
    }
    return { stageDir, cleanup, tarballName };
  } catch (error) {
    cleanup();
    throw error;
  }
}
