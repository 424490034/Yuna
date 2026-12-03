// src/main/utils/binary/BinaryManager.ts
// info 统一二进制工具生命周期管理器（首期接管编码 CLI 安装/升级/卸载/版本）
// info 以应用事实为唯一决策依据；解包器已改名 binaryUnpacker.ts（Task 1.5），本文件不与解包器重名
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { execFile } from 'node:child_process';
import { CODE_CLI_TOOL_PRESETS } from '../../../shared/data/presets/codeCliTools';
import { validateBinaryToolDefinition } from '../../../shared/data/presets/binaryTools';
import type {
  BinaryApplication,
  BinaryToolChangeEvent,
  CustomToolDefinition,
} from '../../../shared/types/binary';
import { BinaryPreferenceStore } from '../nodeServer/store/ai/binaryPreference';
import {
  runMise,
  patchNpmNativeBinary,
  getBinaryInstallSettings,
} from '../aiRuntime/codeCli/packageManager';
import type { CodeCliToolPreset } from '../../../shared/types/codeCli';
import { installedRuntimeDependents } from './binaryDeps';
import { isValidSemver } from './binarySemver';
import { computeApplicationFact } from './binaryFacts';
import { addNpmAllowBuildsOption } from './miseAllowBuilds';
import { buildPeerAnchorDirs } from './peerAnchor';
import {
  isReportedVersionMismatch,
  probeSelfReportedVersion,
  type VersionProbeExec,
} from './selfReportedVersion';
import { findRunningPids } from './processLock';
import {
  MISE_NODE_VERSION,
  getMiseInstallsDir,
  getMiseNodeExecutablePath,
  getMiseNodeBinDir,
  ensureMiseShimHost,
  getBinaryEnv,
} from './binaryEnv';
import { provideManagedPython, buildPipxToolEnv } from './pythonRuntime';
import { isInChina } from '../aiRuntime/inference/regionUtils';
import { aiLogger } from '../logger';

// info 默认版本探测执行器（直接执行目标可执行文件 --version，失败抛错由调用方兜底）
const defaultVersionProbeExec: VersionProbeExec = (file, args, options) =>
  new Promise<string>((resolve, reject) => {
    execFile(
      file,
      args,
      { env: options.env, timeout: options.timeoutMs, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(`${stdout}\n${stderr}`);
      },
    );
  });

// info 中国区未配置 pip index 时依序尝试的镜像链（清华主源同步滞后时由腾讯独立同步兜底）
const CHINA_PIP_INDEXES = [
  'https://pypi.tuna.tsinghua.edu.cn/simple',
  'https://mirrors.cloud.tencent.com/pypi/simple',
] as const;
// info 官方源兜底（镜像全部失败或非中国区最终回退目标）
const OFFICIAL_PIP_INDEX = 'https://pypi.org/simple';
// info pipx 后端 RUNTIME_DEPS：安装前需由应用自供的 Python 解释器（固定 3.12 版本线）
const PIPX_PYTHON_RUNTIME = '3.12';

// info 工具 recipe：统一抽象（preset 映射 + 自定义工具并集）
export interface ToolRecipe {
  name: string;
  tool: string;
  requestedVersion?: string;
  // info preset 安装特性（preset 映射填充；自定义工具默认 npm 后端，三字段缺省）
  install?: 'npm' | 'registry' | 'pipx';
  misePrerelease?: boolean;
  miseNpmShellOut?: boolean;
  // info 原 preset 引用（npmNativeBinary 补装等 preset 级特性用；自定义工具无 preset）
  preset?: CodeCliToolPreset;
}

// info 工具安装/升级结果（version 为安装槽元数据版本；reportedVersion 为二进制自报版本）
export interface BinaryToolActionResult {
  ok: boolean;
  message?: string;
  version?: string;
  // info 二进制自报版本（执行 --version 取回）
  reportedVersion?: string;
  // info 自报版本与安装槽版本不一致（原生二进制被替换）
  versionMismatch?: boolean;
}

// info mise 执行参数（透传 packageManager.runMise：超时 + 预发布 + shell-out + PATH 前置 + 附加环境）
interface MiseRunOptions {
  timeoutMs?: number;
  includePrerelease?: boolean;
  shellOutNpm?: boolean;
  prependPath?: string;
  // info 附加子进程环境（pipx 后端注入 UV_PYTHON 等解释器指定与 pip 镜像变量）
  extraEnv?: Record<string, string>;
}

// info pip index URL 转 pipx registry 格式（pipx backend 需要 `{}/` 后缀派生 UV_INDEX/PIP_INDEX_URL）
function toPipxRegistryUrl(indexUrl: string): string {
  return `${indexUrl.replace(/\/+$/, '')}/{}/`;
}

// info 指名镜像仅当各层同步生效：mise 解析版本走 MISE_PIPX_REGISTRY_URL，下载交给 uv 时只认 extra index
// info （UV_DEFAULT_INDEX 替代 pypi.org，PIP_INDEX_URL 覆盖 pipx fallback）
function pipIndexEnv(index: string): Record<string, string> {
  return {
    PIP_INDEX_URL: index,
    MISE_PIPX_REGISTRY_URL: toPipxRegistryUrl(index),
    UV_DEFAULT_INDEX: index,
    UV_INDEX_URL: index,
  };
}

// info preset 安装超时：大包 + runtime 首次下载耗时更长
const INSTALL_TIMEOUT_MS = 900_000;

// info 内部结构：安装查询结果
export interface InstalledSnapshot {
  entries: { version: string; active?: boolean; installPath?: string }[];
  runnable: boolean;
}

// info 已有 preset id 集合（自定义工具命名冲突校验用；显式 string 避免 Set<CodeCli> 与 string 入参 TS2345）
const PRESET_IDS = new Set<string>(CODE_CLI_TOOL_PRESETS.map((p) => p.id));

// info mise registry --json 单条目（short 为可执行名，backends 为可用安装配方列表）
interface MiseRegistryRawEntry {
  short?: string;
  backends?: string[];
}

// info searchRegistry 返回条目：可执行名 + 首选安装配方（backends 首个）
export interface RegistryEntry {
  name: string;
  tool: string;
}

// info 工具事实快照映射（工具名 → 应用事实 + 版本信息）
export type ToolSnapshotMap = Record<
  string,
  { fact: BinaryApplication; version?: string; latestVersion?: string }
>;

// info 快照缓存 TTL（避免进入面板/多入口并发时重复 spawn mise 查询）
const SNAPSHOT_TTL_MS = 30_000;

// info 快照查询并发上限（避免一次并发起过多 mise 子进程打满主进程）
const SNAPSHOT_QUERY_CONCURRENCY = 4;

/** 受控并发映射：保持输入顺序，最多 limit 个任务并行 */
async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  // info 结果按输入下标回填，保证顺序稳定
  const results: R[] = new Array(items.length);
  // info 下一个待领取的任务下标（worker 间共享）
  let next = 0;
  // info worker：循环领取任务直到取尽
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index] as T, index);
    }
  };
  // info 启动 min(limit, 任务数) 个 worker 并等待全部完成
  const workers = Array.from(
    { length: Math.min(Math.max(1, limit), items.length) },
    () => worker(),
  );
  await Promise.all(workers);
  return results;
}

class BinaryManagerClass {
  // info 操作互斥链：串行化 install/upgrade/remove 等破坏性操作
  private opQueue: Promise<unknown> = Promise.resolve();

  // info 目标可执行文件名（进程占用检测用：preset 取 executable，自定义工具 name 即可执行名）
  private executableNameOf(def: ToolRecipe): string {
    return def.preset?.executable ?? def.name;
  }

  // info 变更通知器：install/upgrade/remove 成功后广播（nodeServer 层订阅转发到渲染进程）
  private readonly changeEmitter = new EventEmitter();
  private static readonly CHANGE_EVENT = 'tool-change';

  // info 最新版本缓存 TTL（10min）
  private static readonly LATEST_TTL_MS = 10 * 60 * 1000;

  // info mise registry 缓存 TTL（10min）
  private static readonly REGISTRY_TTL_MS = 10 * 60 * 1000;

  private latestCache = new Map<
    string,
    { version: string | null; expiresAt: number }
  >();

  // info mise registry 查询结果条目（可执行名 → 首选安装配方）
  private registryCache: {
    entries: RegistryEntry[];
    expiresAt: number;
  } | null = null;

  // info 工具快照结果缓存（TTL 内复用，安装/升级/卸载后失效）
  private snapshotCache: { result: ToolSnapshotMap; expiresAt: number } | null = null;

  // info 快照查询在途 Promise（并发去重，避免多入口同时 spawn mise）
  private snapshotInflight: Promise<ToolSnapshotMap> | null = null;

  // info 快照代数（失效时递增，阻止旧的在途查询回写过期缓存）
  private snapshotGeneration = 0;

  // info 互斥执行：同一时刻仅一个破坏性操作运行
  runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.opQueue.then(fn, fn);
    this.opQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  // info 订阅工具变更事件（install/upgrade/remove 成功后回调），返回取消订阅函数
  onChange(listener: (event: BinaryToolChangeEvent) => void): () => void {
    this.changeEmitter.on(BinaryManagerClass.CHANGE_EVENT, listener);
    return () => {
      this.changeEmitter.off(BinaryManagerClass.CHANGE_EVENT, listener);
    };
  }

  // info 广播工具变更事件（仅成功路径触发；nodeServer 层订阅后转发渲染进程）
  private emitChange(event: BinaryToolChangeEvent): void {
    // info 安装/升级/卸载成功后失效快照缓存，保证后续读取到最新事实
    this.invalidateSnapshotCache();
    this.changeEmitter.emit(BinaryManagerClass.CHANGE_EVENT, event);
  }

  // info 失效工具快照缓存（安装/升级/卸载后调用，下次读取重新构建）
  invalidateSnapshotCache(): void {
    this.snapshotCache = null;
    this.snapshotInflight = null;
    // info 递增代数：让失效前发起、失效后才完成的在途查询不再回写缓存
    this.snapshotGeneration += 1;
  }

  // info 测试隔离：清空内部 TTL 缓存（仅测试引用，业务代码不消费）
  resetCachesForTests(): void {
    this.latestCache.clear();
    this.registryCache = null;
    this.invalidateSnapshotCache();
  }

  // info 工具定义并集：固定 preset（miseTool + requestedVersion 缺省） + 自定义工具
  async getToolDefinitions(): Promise<ToolRecipe[]> {
    const presets: ToolRecipe[] = CODE_CLI_TOOL_PRESETS.map((preset) => ({
      name: preset.id,
      tool: preset.miseTool,
      requestedVersion: undefined,
      install: preset.install,
      misePrerelease: preset.misePrerelease,
      miseNpmShellOut: preset.miseNpmShellOut,
      preset,
    }));
    const custom = await BinaryPreferenceStore.getCustomTools();
    const customRecipes: ToolRecipe[] = custom.map((c) => ({
      name: c.name,
      tool: c.tool,
      requestedVersion: c.requestedVersion,
    }));
    return [...presets, ...customRecipes];
  }

  // info 新增自定义工具（名称唯一且不与 preset id 冲突；复用 validateBinaryToolDefinition 语法校验）
  async addCustomTool(definition: CustomToolDefinition): Promise<void> {
    if (PRESET_IDS.has(definition.name)) {
      throw new Error(`自定义工具名称与内置工具冲突: ${definition.name}`);
    }
    // info 语法校验（name/tool/requestedVersion 正则，复用既有资产 binaryTools.validateBinaryToolDefinition）
    validateBinaryToolDefinition(definition);
    const existing = await BinaryPreferenceStore.getCustomTools();
    if (existing.some((t) => t.name === definition.name)) {
      throw new Error(`自定义工具已存在: ${definition.name}`);
    }
    await BinaryPreferenceStore.setCustomTools([...existing, definition]);
  }

  // info 删除自定义工具（按名称）
  async removeCustomTool(name: string): Promise<void> {
    const existing = await BinaryPreferenceStore.getCustomTools();
    await BinaryPreferenceStore.setCustomTools(
      existing.filter((t) => t.name !== name),
    );
  }

  // info 默认查询已安装（mise ls --json + 可运行探测）
  private async queryInstalled(tool: string): Promise<InstalledSnapshot> {
    try {
      const stdout = await this.execMise(['ls', '--json', tool]);
      const parsed = JSON.parse(stdout) as Record<
        string,
        Array<{ version?: string; active?: boolean; install_path?: string; installPath?: string }>
      >;
      const entries = Object.values(parsed)
        .flat()
        .filter((e) => e.version)
        .map((e) => ({
          version: e.version as string,
          active: e.active,
          // info mise 自报的真实安装目录（字段名兼容 snake/camel 两种写法）
          ...(typeof (e.install_path ?? e.installPath) === 'string' && (e.install_path ?? e.installPath)
            ? { installPath: (e.install_path ?? e.installPath) as string }
            : {}),
        }));
      return { entries, runnable: entries.length > 0 };
    } catch {
      return { entries: [], runnable: false };
    }
  }

  // info 默认 mise 执行（复用 packageManager.runMise 既有封装：隔离环境 + 超时 + 进程树清理 + 镜像注入）
  private execMise(args: string[], opts?: MiseRunOptions): Promise<string> {
    return runMise(args, opts);
  }

  // info 拉取 mise registry 并展平为可执行名条目（TTL 缓存；失败向调用方抛错，不静默吞掉）
  private async loadRegistry(
    runMiseFn: (args: string[], opts?: MiseRunOptions) => Promise<string>,
  ): Promise<RegistryEntry[]> {
    if (this.registryCache && this.registryCache.expiresAt > Date.now()) {
      return this.registryCache.entries;
    }
    const stdout = await runMiseFn(['registry', '--json']);
    const parsed = JSON.parse(stdout) as MiseRegistryRawEntry[];
    const entries = parsed.flatMap((e) =>
      e.short && e.backends?.length
        ? [{ name: e.short, tool: e.backends[0] }]
        : [],
    );
    this.registryCache = {
      entries,
      expiresAt: Date.now() + BinaryManagerClass.REGISTRY_TTL_MS,
    };
    return entries;
  }

  // info 按可执行名搜索 mise registry（空查询返回空数组；首条 backends 作为推荐安装配方）
  async searchRegistry(
    query: string,
    opts?: {
      inject?: {
        runMise?: (args: string[], opts?: MiseRunOptions) => Promise<string>;
      };
    },
  ): Promise<RegistryEntry[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const runMise =
      opts?.inject?.runMise ??
      ((args: string[], mopts?: MiseRunOptions) => this.execMise(args, mopts));
    let registry: RegistryEntry[];
    try {
      registry = await this.loadRegistry(runMise);
    } catch (error) {
      // info registry 查询失败必须让调用方感知（静默返回空会让 AI 误判无可装工具）
      console.warn('[BinaryManager] 加载 mise registry 失败:', error);
      throw error;
    }
    const q = trimmed.toLowerCase();
    return registry
      .filter((entry) => entry.name.toLowerCase().includes(q))
      .slice(0, 50);
  }

  // info 按工具名安装（fail-closed 决策树：未知名/conflict/unknown 状态拒绝；applied 无 target 直接成功；其余委托 installTool）
  async installByName(
    name: string,
    targetVersion?: string,
    opts?: {
      inject?: {
        getInstalled?: (tool: string) => Promise<InstalledSnapshot>;
        runMise?: (args: string[], opts?: MiseRunOptions) => Promise<string>;
      };
    },
  ): Promise<BinaryToolActionResult> {
    const def = (await this.getToolDefinitions()).find((d) => d.name === name);
    if (!def) return { ok: false, message: `未知的工具: ${name}` };
    const getInstalled =
      opts?.inject?.getInstalled ??
      ((tool: string) => this.queryInstalled(tool));
    const requested = targetVersion ?? def.requestedVersion ?? 'latest';
    try {
      this.assertValidRequested(requested);
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      };
    }
    const snapshot = await getInstalled(def.tool);
    const fact = computeApplicationFact({
      requestedVersion: requested === 'latest' ? undefined : requested,
      installedEntries: snapshot.entries,
      runnable: snapshot.runnable,
    });
    // info 安装状态不可确认：fail-closed 拒绝
    if (fact.status === 'unknown') {
      return { ok: false, message: '无法确认当前安装状态，已阻止安装' };
    }
    // info 已按 requested 就绪且无定向版本 → 无需重复安装
    if (fact.status === 'applied' && !targetVersion) {
      return {
        ok: true,
        message: '该工具已安装，无需重复安装',
        version: fact.version,
      };
    }
    // info absent/broken 或显式 pin 版本 → 委托 installTool 执行（内部串行锁 + 安装后复验）
    return this.installTool(name, {
      ...(targetVersion ? { targetVersion } : {}),
      ...(opts?.inject
        ? {
            inject: {
              ...(opts.inject.getInstalled
                ? { getInstalled: opts.inject.getInstalled }
                : {}),
              ...(opts.inject.runMise ? { runMise: opts.inject.runMise } : {}),
            },
          }
        : {}),
    });
  }

  // info pipx 后端安装执行：mise pipx shell-out 到 uv，解释器由 UV_PYTHON 指定（不向 mise use 传 python runtime）
  // info 镜像策略：用户显式配置 pip index 单次直用（重试他源会静默改换下载来源）；
  // info 中国区无配置时依序尝试镜像链 + 官方兜底；非中国区无配置时直连官方
  private async installPipxTool(
    args: string[],
    pythonPath: string,
    includePrerelease: boolean,
    runMiseFn: (args: string[], opts?: MiseRunOptions) => Promise<string>,
  ): Promise<void> {
    const userPipIndex = getBinaryInstallSettings().pipIndexUrl;
    // info 用户显式配置 pip index 时按配置执行一次（尊重用户选择，不回退其他源）
    if (userPipIndex) {
      await runMiseFn(args, {
        timeoutMs: INSTALL_TIMEOUT_MS,
        includePrerelease,
        extraEnv: {
          ...buildPipxToolEnv(pythonPath),
          ...pipIndexEnv(userPipIndex),
        },
      });
      return;
    }
    if (!isInChina()) {
      await runMiseFn(args, {
        timeoutMs: INSTALL_TIMEOUT_MS,
        includePrerelease,
        extraEnv: buildPipxToolEnv(pythonPath),
      });
      return;
    }
    // info 中国区无配置：依序尝试镜像链，全部失败再回退官方源（新发布版本可能尚未同步到镜像）
    const failures: string[] = [];
    for (const index of [...CHINA_PIP_INDEXES, OFFICIAL_PIP_INDEX]) {
      try {
        await runMiseFn(args, {
          timeoutMs: INSTALL_TIMEOUT_MS,
          includePrerelease,
          extraEnv: { ...buildPipxToolEnv(pythonPath), ...pipIndexEnv(index) },
        });
        return;
      } catch (error) {
        failures.push(
          `${new URL(index).host}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    throw new Error(`所有 PyPI 镜像均安装失败\n${failures.join('\n')}`);
  }

  // info 释放 mise 全局 python 选择（pipx 后端已由应用自供 Python，残留选择会使 mise 报告未托管 runtime）
  // info --no-prune 仅移除全局 config 记录保留安装目录：早前工具的 pyvenv.cfg 指向其中，卸载会破坏 venv 引用
  private async releaseMisePythonSelection(
    runMiseFn: (args: string[], opts?: MiseRunOptions) => Promise<string>,
  ): Promise<void> {
    // info 用户以自定义工具显式管理 python 时不动其选择（仅自定义工具视为用户所有权，preset 不含 python）
    const customs = await BinaryPreferenceStore.getCustomTools();
    const userOwned = customs.some(
      (c) => c.tool.split('@')[0].replace(/^core:/, '') === 'python',
    );
    if (userOwned) return;
    try {
      await runMiseFn(['unuse', '-g', '--no-prune', 'python'], {});
    } catch (error) {
      // info 工具本体已装好，残留选择清理失败不影响结果，仅告警
      console.warn('[BinaryManager] 清理 mise python 选择失败（忽略）:', error);
    }
  }

  // info 计算 requested：targetVersion ?? definition.requestedVersion ?? 'latest'
  private computeRequested(def: ToolRecipe, targetVersion?: string): string {
    return targetVersion ?? def.requestedVersion ?? 'latest';
  }

  // info 上报版本：active 优先（多版本并存时 entries[0] 未必是当前生效版本）
  private pickReportedVersion(
    entries: { version: string; active?: boolean }[],
  ): string | undefined {
    return entries.find((entry) => entry.active)?.version ?? entries[0]?.version;
  }

  // info 选取 peer 校验锚点目录：优先 active 条目自报安装目录，回退首个条目的自报路径
  private pickInstallPath(
    entries: { installPath?: string; active?: boolean }[],
  ): string | undefined {
    return entries.find((entry) => entry.active)?.installPath ?? entries[0]?.installPath;
  }

  /**
   * 探测原生二进制自报版本（两类场景）：
   * 1) npmNativeBinary：wrapper 的 bin 是 stub，真实二进制由平台包补装，包装版本与原生版本可能不一致；
   * 2) miseNpmShellOut（DSH）：shim 解析的是当前实际可执行的版本，可能与安装槽记录的版本不同
   *    （例如手工安装过其它版本）。两者都只有执行二进制才能发现差异。
   * 探测失败（超时/无版本号）不影响安装结果，仅不做版本比对。
   */
  private async probeSelfReportedVersion(
    def: ToolRecipe,
    expectedVersion: string | undefined,
    exec?: VersionProbeExec,
  ): Promise<{ reportedVersion?: string; versionMismatch?: boolean }> {
    const executable = def.preset?.executable;
    const needsSelfReport = Boolean(
      def.preset?.npmNativeBinary || def.preset?.miseNpmShellOut,
    );
    if (!executable || def.install !== 'npm' || !needsSelfReport) return {};
    const reportedVersion = await probeSelfReportedVersion({
      executable,
      env: { ...process.env, ...getBinaryEnv() } as NodeJS.ProcessEnv,
      exec: exec ?? defaultVersionProbeExec,
    });
    if (!reportedVersion) return {};
    const versionMismatch = isReportedVersionMismatch(expectedVersion, reportedVersion);
    if (versionMismatch) {
      aiLogger.warn(
        `[BinaryManager] ${def.name} 自报版本 ${reportedVersion} 与安装槽版本 ${expectedVersion ?? '未知'} 不一致`,
      );
    }
    return { reportedVersion, ...(versionMismatch ? { versionMismatch: true } : {}) };
  }

  // info 安装/升级前置：requested 严格 semver 校验（latest 除外），非法版本拒绝（spec 版本感知契约）
  private assertValidRequested(requested: string): void {
    if (requested !== 'latest' && !isValidSemver(requested)) {
      throw new Error(`非法版本号: ${requested}`);
    }
  }

  // info 必需 peer 依赖完整性校验（声明 requiredPeer 的 preset 才生效，否则零成本通过）：
  // info 传递性 peer 不会被 npm 自动安装，安装可能「报成功」但实际缺失；从已装目录按运行时解析链校验
  // info 锚点优先用 mise 自报安装目录（install_path），回退到目录命名规则推导路径，避免规则演进导致校验失效
  // info 全部候选都无法解析 host 视为上游重构了包结构，不能据此判定本机安装损坏（fail-open）
  private verifyRequiredPeer(
    def: ToolRecipe,
    version: string | undefined,
    installPath?: string,
  ): { ok: true } | { ok: false; message: string } {
    const required = def.preset?.requiredPeer;
    const packageName = def.preset?.packageName;
    if (!required || !packageName || !version) return { ok: true };
    // info 按目录命名规则推导的版本目录（自报路径缺失时的兜底）
    const installDirName = `npm-${packageName.replace(/^@/, '').replace(/\//g, '-')}`;
    const derivedVersionDir = join(
      getMiseInstallsDir(),
      installDirName,
      version,
    );
    const anchorDirs = buildPeerAnchorDirs({
      installPath,
      derivedVersionDir,
      packageName,
    });
    // info 逐个候选锚点解析 host；host 解析成功后立即判定 peer（不再尝试后续候选）
    for (const wrapperDir of anchorDirs) {
      let hostEntry: string;
      try {
        hostEntry = createRequire(join(wrapperDir, 'package.json')).resolve(required.host);
      } catch {
        continue;
      }
      try {
        createRequire(hostEntry).resolve(required.peer);
        return { ok: true };
      } catch {
        return {
          ok: false,
          message: `安装不完整：必需依赖 ${required.peer} 缺失（${required.host} 运行时解析失败），请重新安装后重试`,
        };
      }
    }
    return { ok: true };
  }

  // info 解析 ACP adapter 安装配方（仅 adapter 型且声明 npm 包时返回）
  private resolveAcpAdapterRecipe(cliId: string): {
    tool: string;
    requestedVersion: string;
    binName: string;
  } | null {
    const preset = CODE_CLI_TOOL_PRESETS.find((item) => item.id === cliId);
    const acp = preset?.acp;
    if (!acp || acp.kind !== 'adapter' || !acp.acpPackageName || !acp.acpBinName) {
      return null;
    }
    // info adapter 使用精确版本 pin，禁止 range 漂移
    if (!acp.acpVersionPin) {
      return null;
    }
    return {
      tool: `npm:${acp.acpPackageName}`,
      requestedVersion: acp.acpVersionPin,
      binName: acp.acpBinName,
    };
  }

  // info 查询 ACP adapter 已安装版本（无 adapter 配方或未安装返回 null）
  async getAcpAdapterVersion(
    cliId: string,
    opts?: { inject?: { getInstalled?: (tool: string) => Promise<InstalledSnapshot> } },
  ): Promise<string | null> {
    const recipe = this.resolveAcpAdapterRecipe(cliId);
    if (!recipe) {
      return null;
    }
    const getInstalled =
      opts?.inject?.getInstalled ??
      ((tool: string) => this.queryInstalled(tool));
    const snapshot = await getInstalled(recipe.tool);
    return this.pickReportedVersion(snapshot.entries) ?? null;
  }

  // info 安装/修复 ACP adapter（精确版本；复用 mise 锁、node runtime 与 reshim）
  async installAcpAdapter(
    cliId: string,
    opts?: {
      inject?: {
        runMise?: (args: string[], opts?: MiseRunOptions) => Promise<string>;
        getInstalled?: (tool: string) => Promise<InstalledSnapshot>;
        findRunningPids?: (executableName: string) => Promise<number[]>;
      };
    },
  ): Promise<BinaryToolActionResult> {
    return this.runExclusive(async () => {
      const recipe = this.resolveAcpAdapterRecipe(cliId);
      // info native 型（OpenCode）无 adapter：直接成功
      if (!recipe) {
        return { ok: true };
      }
      const runMise =
        opts?.inject?.runMise ??
        ((args: string[], mopts?: MiseRunOptions) => this.execMise(args, mopts));
      const getInstalled =
        opts?.inject?.getInstalled ??
        ((tool: string) => this.queryInstalled(tool));
      const findPids = opts?.inject?.findRunningPids ?? findRunningPids;
      const snapshot = await getInstalled(recipe.tool);
      const fact = computeApplicationFact({
        requestedVersion: recipe.requestedVersion,
        installedEntries: snapshot.entries,
        runnable: snapshot.runnable,
      });
      // info 已安装目标版本：no-op
      if (fact.status === 'applied') {
        return { ok: true, version: fact.version };
      }
      // info 运行中禁止替换（Windows 文件锁）
      const runningPids = await findPids(recipe.binName);
      if (runningPids.length > 0) {
        return {
          ok: false,
          message: `${recipe.binName} 正在运行（PID: ${runningPids.join(', ')}），请先关闭运行中的 ACP 会话后重试`,
        };
      }
      try {
        // info npm adapter 需要 node runtime；缺失时先就绪
        if (!existsSync(getMiseNodeExecutablePath())) {
          await runMise(
            ['use', '-g', '--pin', `node@${MISE_NODE_VERSION}`],
            { timeoutMs: INSTALL_TIMEOUT_MS },
          );
        }
        await runMise(
          [
            'use',
            '-g',
            `node@${MISE_NODE_VERSION}`,
            `${recipe.tool}@${recipe.requestedVersion}`,
          ],
          { timeoutMs: INSTALL_TIMEOUT_MS },
        );
        await runMise(['reshim']);
        ensureMiseShimHost();
      } catch (error) {
        return {
          ok: false,
          message: `ACP adapter 安装失败：${error instanceof Error ? error.message : String(error)}`,
        };
      }
      const after = await getInstalled(recipe.tool);
      const afterFact = computeApplicationFact({
        requestedVersion: recipe.requestedVersion,
        installedEntries: after.entries,
        runnable: after.runnable,
      });
      if (afterFact.status !== 'applied') {
        return { ok: false, message: `ACP adapter 安装复验失败：${cliId}` };
      }
      this.emitChange({ toolId: `${cliId}:acp`, action: 'install', version: afterFact.version });
      return { ok: true, version: afterFact.version };
    });
  }

  // info 卸载 ACP adapter（native 型 no-op；缺失视为成功）
  async removeAcpAdapter(
    cliId: string,
    opts?: {
      inject?: {
        runMise?: (args: string[], opts?: MiseRunOptions) => Promise<string>;
        getInstalled?: (tool: string) => Promise<InstalledSnapshot>;
        findRunningPids?: (executableName: string) => Promise<number[]>;
      };
    },
  ): Promise<{ ok: boolean; message?: string }> {
    return this.runExclusive(async () => {
      const recipe = this.resolveAcpAdapterRecipe(cliId);
      if (!recipe) {
        return { ok: true };
      }
      const runMise =
        opts?.inject?.runMise ??
        ((args: string[]) => this.execMise(args));
      const getInstalled =
        opts?.inject?.getInstalled ??
        ((tool: string) => this.queryInstalled(tool));
      const findPids = opts?.inject?.findRunningPids ?? findRunningPids;
      const snapshot = await getInstalled(recipe.tool);
      const fact = computeApplicationFact({
        installedEntries: snapshot.entries,
        runnable: snapshot.runnable,
      });
      if (fact.status === 'absent') {
        return { ok: true };
      }
      const runningPids = await findPids(recipe.binName);
      if (runningPids.length > 0) {
        return {
          ok: false,
          message: `${recipe.binName} 正在运行（PID: ${runningPids.join(', ')}），请先关闭运行中的 ACP 会话后重试`,
        };
      }
      try {
        await runMise(['unuse', '-g', recipe.tool]);
        await runMise(['uninstall', '--all', recipe.tool]);
        await runMise(['reshim']);
        ensureMiseShimHost();
      } catch (error) {
        return {
          ok: false,
          message: `ACP adapter 卸载失败：${error instanceof Error ? error.message : String(error)}`,
        };
      }
      this.emitChange({ toolId: `${cliId}:acp`, action: 'remove' });
      return { ok: true };
    });
  }

  // info 安装工具（applied 且无 target → no-op；applied 但 target 不同 → 定向安装）
  async installTool(
    name: string,
    opts?: {
      targetVersion?: string;
      inject?: {
        runMise?: (args: string[], opts?: MiseRunOptions) => Promise<string>;
        getInstalled?: (tool: string) => Promise<InstalledSnapshot>;
        patchNativeBinary?: (preset: CodeCliToolPreset) => Promise<void>;
        providePython?: (version: string) => Promise<string>;
        execVersionProbe?: VersionProbeExec;
      };
    },
  ): Promise<BinaryToolActionResult> {
    return this.runExclusive(async () => {
      const def = (await this.getToolDefinitions()).find(
        (d) => d.name === name,
      );
      if (!def) return { ok: false, message: `未知的工具: ${name}` };
      const runMise =
        opts?.inject?.runMise ??
        ((args: string[], mopts?: MiseRunOptions) =>
          this.execMise(args, mopts));
      const getInstalled =
        opts?.inject?.getInstalled ??
        ((tool: string) => this.queryInstalled(tool));
      const patchNativeBinary =
        opts?.inject?.patchNativeBinary ?? patchNpmNativeBinary;
      // info pipx 后端 Python 解释器供应（默认走 provideManagedPython 公共模块，可注入 mock）
      const providePython = opts?.inject?.providePython ?? provideManagedPython;
      const requested = this.computeRequested(def, opts?.targetVersion);
      // info requested 严格 semver 校验（latest 除外）
      try {
        this.assertValidRequested(requested);
      } catch (error) {
        return {
          ok: false,
          message: error instanceof Error ? error.message : String(error),
        };
      }
      const snapshot = await getInstalled(def.tool);
      const fact = computeApplicationFact({
        requestedVersion: requested === 'latest' ? undefined : requested,
        installedEntries: snapshot.entries,
        runnable: snapshot.runnable,
      });
      // info applied 且无定向 target → no-op
      if (fact.status === 'applied' && !opts?.targetVersion) {
        return { ok: true, message: '该工具已安装，无需重复安装' };
      }
      // info 执行安装：mise use -g <runtime> <tool>@<requested> + reshim
      try {
        // info preset 安装特性：npm 后端注入 node runtime；shell-out 单独就绪 runtime；prerelease 加 releaseAge 标志
        const includePrerelease = def.misePrerelease ?? false;
        const shellOutNpm = def.miseNpmShellOut ?? false;
        const isRegistry = def.install === 'registry';
        const isPipx = def.install === 'pipx';
        const releaseAgeArgs = includePrerelease
          ? ['--minimum-release-age', '0s']
          : [];
        // info pipx 分支：应用自供 Python（UV_PYTHON 指定解释器），不进 use 命令的 runtime 参数
        if (isPipx) {
          const pythonPath = await providePython(PIPX_PYTHON_RUNTIME);
          const spec = `${def.tool}@${requested}`;
          await this.installPipxTool(
            ['use', '-g', ...releaseAgeArgs, spec],
            pythonPath,
            includePrerelease,
            runMise,
          );
          // info 安装后释放 mise 全局 python 选择（应用自供，不留 runtime 残留）
          await this.releaseMisePythonSelection(runMise);
          await runMise(['reshim']);
          ensureMiseShimHost();
        } else {
          // info shell-out / registry 后端不进 use 命令的 runtime 参数（npm 包装 shim 或原生二进制）
          let runtimeBin: string | undefined;
          if (shellOutNpm) {
            // info 先确保 node runtime 就绪并返回其 bin 目录（prependPath 供 shell-out shim 解析 node/npm）
            if (!existsSync(getMiseNodeExecutablePath())) {
              await runMise(
                ['use', '-g', '--pin', `node@${MISE_NODE_VERSION}`],
                { timeoutMs: INSTALL_TIMEOUT_MS },
              );
            }
            runtimeBin = getMiseNodeBinDir();
          }
          const runtimeArgs =
            !isRegistry && !shellOutNpm ? [`node@${MISE_NODE_VERSION}`] : [];
          // info npm 生命周期脚本白名单随 spec 传递：白名单外的包安装仍成功但跳过构建脚本
          const toolSpec = addNpmAllowBuildsOption(
            def.tool,
            def.preset?.npmAllowBuilds,
          );
          const spec = `${toolSpec}@${requested}`;
          await runMise(
            ['use', '-g', ...releaseAgeArgs, ...runtimeArgs, spec],
            {
              timeoutMs: INSTALL_TIMEOUT_MS,
              includePrerelease,
              shellOutNpm,
              prependPath: runtimeBin,
            },
          );
          await runMise(['reshim']);
          ensureMiseShimHost();
        }
        // info npm 后端 + npmNativeBinary：wrapper 的 bin 为 stub，需补装平台原生二进制（真实 CLI 才可运行）
        if (def.install === 'npm' && def.preset?.npmNativeBinary) {
          try {
            await patchNativeBinary(def.preset);
          } catch (error) {
            return {
              ok: false,
              message: `原生二进制补装失败：${error instanceof Error ? error.message : String(error)}`,
            };
          }
        }
      } catch (error) {
        return {
          ok: false,
          message: error instanceof Error ? error.message : String(error),
        };
      }
      // info 安装后复验：requested 命中
      const after = await getInstalled(def.tool);
      const afterFact = computeApplicationFact({
        requestedVersion: requested === 'latest' ? undefined : requested,
        installedEntries: after.entries,
        runnable: after.runnable,
      });
      if (afterFact.status !== 'applied') {
        return {
          ok: false,
          message: `安装验证失败：${name} 未按 ${requested} 就绪`,
        };
      }
      // info 必需 peer 依赖复验（版本命中后按已装目录校验，缺失判定安装不完整）
      const installedVersion = this.pickReportedVersion(after.entries);
      const peerCheck = this.verifyRequiredPeer(
        def,
        installedVersion,
        this.pickInstallPath(after.entries),
      );
      if (!peerCheck.ok) return peerCheck;
      // info 原生二进制自报版本探测（仅 npmNativeBinary：包装 stub 被平台原生包替换的场景）
      const selfReported = await this.probeSelfReportedVersion(
        def,
        installedVersion,
        opts?.inject?.execVersionProbe,
      );
      // info 安装成功使 own latest 缓存失效（委托后 handler 不再调 packageManager.invalidateLatestVersionCache）
      this.latestCache.delete(def.tool);
      this.emitChange({
        toolId: name,
        action: 'install',
        version: installedVersion,
      });
      return {
        ok: true,
        version: installedVersion,
        ...(selfReported.reportedVersion
          ? { reportedVersion: selfReported.reportedVersion }
          : {}),
        ...(selfReported.versionMismatch ? { versionMismatch: true } : {}),
      };
    });
  }

  // info 升级工具（升级后总是 prune 清理旧版本并容错；无 target 时按 requested 安装最新）
  async upgradeTool(
    name: string,
    opts?: {
      targetVersion?: string;
      inject?: {
        runMise?: (args: string[], opts?: MiseRunOptions) => Promise<string>;
        getInstalled?: (tool: string) => Promise<InstalledSnapshot>;
        patchNativeBinary?: (preset: CodeCliToolPreset) => Promise<void>;
        providePython?: (version: string) => Promise<string>;
        findRunningPids?: (executableName: string) => Promise<number[]>;
        execVersionProbe?: VersionProbeExec;
      };
    },
  ): Promise<BinaryToolActionResult> {
    return this.runExclusive(async () => {
      const def = (await this.getToolDefinitions()).find(
        (d) => d.name === name,
      );
      if (!def) return { ok: false, message: `未知的工具: ${name}` };
      const runMise =
        opts?.inject?.runMise ??
        ((args: string[], mopts?: MiseRunOptions) =>
          this.execMise(args, mopts));
      const getInstalled =
        opts?.inject?.getInstalled ??
        ((tool: string) => this.queryInstalled(tool));
      const patchNativeBinary =
        opts?.inject?.patchNativeBinary ?? patchNpmNativeBinary;
      // info pipx 后端 Python 解释器供应（默认走 provideManagedPython 公共模块，可注入 mock）
      const providePython = opts?.inject?.providePython ?? provideManagedPython;
      // info 进程占用检测（默认 tasklist 实现，可注入 mock）
      const findPids = opts?.inject?.findRunningPids ?? findRunningPids;
      let requested = this.computeRequested(def, opts?.targetVersion);
      // info requested 严格 semver 校验（latest 除外）
      try {
        this.assertValidRequested(requested);
      } catch (error) {
        return {
          ok: false,
          message: error instanceof Error ? error.message : String(error),
        };
      }
      // info Windows 文件锁：目标可执行文件运行中时 mise 清理/替换会失败（os error 5），先拦截给出可操作提示
      const runningPids = await findPids(this.executableNameOf(def));
      if (runningPids.length > 0) {
        return {
          ok: false,
          message: `${this.executableNameOf(def)} 正在运行（PID: ${runningPids.join(', ')}），请先关闭运行中的 CLI 终端后重试升级`,
        };
      }
      // info 升级必须定向：无显式 target 时先解析 registry latest（prerelease 工具走预发布查询线），解析失败拒绝升级（不盲升 @latest）；
      // info 置于占用拦截之后，避免运行中工具白做网络查询
      if (requested === 'latest') {
        const latest = await this.getLatestVersion(
          name,
          opts?.inject?.runMise
            ? { inject: { runMise: opts.inject.runMise } }
            : undefined,
        );
        if (!latest) {
          return {
            ok: false,
            message: '无法获取最新版本（registry 查询失败），请稍后重试',
          };
        }
        requested = latest;
      }
      // info 执行升级：mise use -g <runtime> <tool>@<requested> + prune 清理旧版本 + reshim
      try {
        // info preset 安装特性：npm 后端注入 node runtime；shell-out 单独就绪 runtime；prerelease 加 releaseAge 标志
        const includePrerelease = def.misePrerelease ?? false;
        const shellOutNpm = def.miseNpmShellOut ?? false;
        const isRegistry = def.install === 'registry';
        const isPipx = def.install === 'pipx';
        const releaseAgeArgs = includePrerelease
          ? ['--minimum-release-age', '0s']
          : [];
        // info pipx 分支：应用自供 Python（UV_PYTHON 指定解释器），不进 use 命令的 runtime 参数
        if (isPipx) {
          const pythonPath = await providePython(PIPX_PYTHON_RUNTIME);
          const spec = `${def.tool}@${requested}`;
          await this.installPipxTool(
            ['use', '-g', ...releaseAgeArgs, spec],
            pythonPath,
            includePrerelease,
            runMise,
          );
          // info 安装后释放 mise 全局 python 选择（应用自供，不留 runtime 残留）
          await this.releaseMisePythonSelection(runMise);
          await runMise(['reshim']);
        } else {
          // info shell-out / registry 后端不进 use 命令的 runtime 参数（npm 包装 shim 或原生二进制）
          let runtimeBin: string | undefined;
          if (shellOutNpm) {
            // info 先确保 node runtime 就绪并返回其 bin 目录（prependPath 供 shell-out shim 解析 node/npm）
            if (!existsSync(getMiseNodeExecutablePath())) {
              await runMise(
                ['use', '-g', '--pin', `node@${MISE_NODE_VERSION}`],
                { timeoutMs: INSTALL_TIMEOUT_MS },
              );
            }
            runtimeBin = getMiseNodeBinDir();
          }
          const runtimeArgs =
            !isRegistry && !shellOutNpm ? [`node@${MISE_NODE_VERSION}`] : [];
          // info npm 生命周期脚本白名单随 spec 传递：白名单外的包安装仍成功但跳过构建脚本
          const toolSpec = addNpmAllowBuildsOption(
            def.tool,
            def.preset?.npmAllowBuilds,
          );
          const spec = `${toolSpec}@${requested}`;
          await runMise(
            ['use', '-g', ...releaseAgeArgs, ...runtimeArgs, spec],
            {
              timeoutMs: INSTALL_TIMEOUT_MS,
              includePrerelease,
              shellOutNpm,
              prependPath: runtimeBin,
            },
          );
          await runMise(['reshim']);
        }
        // info 升级后清理废弃版本：升级语义下旧版本必废弃，
        // info 不依赖显式 target；prune 尽力而为，失败仅告警不连坐升级（新版本已就绪，残留仅占磁盘）
        if (!isPipx) {
          try {
            await runMise(['prune', def.tool]);
            await runMise(['reshim']);
            ensureMiseShimHost();
          } catch (error) {
            console.warn('[BinaryManager] 清理旧版本失败（忽略，不影响升级结果）:', error);
          }
        }
        // info npm 后端 + npmNativeBinary：升级后同样需补装平台原生二进制（wrapper bin 被 npm 重装覆盖为 stub）
        if (def.install === 'npm' && def.preset?.npmNativeBinary) {
          try {
            await patchNativeBinary(def.preset);
          } catch (error) {
            return {
              ok: false,
              message: `原生二进制补装失败：${error instanceof Error ? error.message : String(error)}`,
            };
          }
        }
      } catch (error) {
        return {
          ok: false,
          message: error instanceof Error ? error.message : String(error),
        };
      }
      // info 升级后复验：requested 命中
      const after = await getInstalled(def.tool);
      const afterFact = computeApplicationFact({
        requestedVersion: requested === 'latest' ? undefined : requested,
        installedEntries: after.entries,
        runnable: after.runnable,
      });
      if (afterFact.status !== 'applied') {
        return {
          ok: false,
          message: `升级验证失败：${name} 未按 ${requested} 就绪`,
        };
      }
      // info 必需 peer 依赖复验（版本命中后按已装目录校验，缺失判定安装不完整）
      const upgradedVersion = this.pickReportedVersion(after.entries);
      const peerCheck = this.verifyRequiredPeer(
        def,
        upgradedVersion,
        this.pickInstallPath(after.entries),
      );
      if (!peerCheck.ok) return peerCheck;
      // info 原生二进制自报版本探测（仅 npmNativeBinary：包装 stub 被平台原生包替换的场景）
      const selfReported = await this.probeSelfReportedVersion(
        def,
        upgradedVersion,
        opts?.inject?.execVersionProbe,
      );
      // info 升级成功使 own latest 缓存失效（委托后 handler 不再调 packageManager.invalidateLatestVersionCache）
      this.latestCache.delete(def.tool);
      this.emitChange({
        toolId: name,
        action: 'upgrade',
        version: upgradedVersion,
      });
      return {
        ok: true,
        version: upgradedVersion,
        ...(selfReported.reportedVersion
          ? { reportedVersion: selfReported.reportedVersion }
          : {}),
        ...(selfReported.versionMismatch ? { versionMismatch: true } : {}),
      };
    });
  }

  // info 卸载工具（fail-closed：unknown/conflict 拒绝；依赖命中阻断；清理后复验 absent）
  async removeTool(
    name: string,
    opts?: {
      inject?: {
        runMise?: (args: string[]) => Promise<string>;
        getInstalled?: (tool: string) => Promise<InstalledSnapshot>;
        findDependents?: (tool: string) => Promise<string[]>;
        findRunningPids?: (executableName: string) => Promise<number[]>;
        execVersionProbe?: VersionProbeExec;
      };
    },
  ): Promise<{ ok: boolean; message?: string }> {
    return this.runExclusive(async () => {
      const def = (await this.getToolDefinitions()).find(
        (d) => d.name === name,
      );
      if (!def) return { ok: false, message: `未知的工具: ${name}` };
      const runMise =
        opts?.inject?.runMise ?? ((args: string[]) => this.execMise(args));
      const getInstalled =
        opts?.inject?.getInstalled ??
        ((tool: string) => this.queryInstalled(tool));
      const findDependents =
        opts?.inject?.findDependents ?? installedRuntimeDependents;
      // info 进程占用检测（默认 tasklist 实现，可注入 mock）
      const findPids = opts?.inject?.findRunningPids ?? findRunningPids;

      // info 实时应用事实决策
      const snapshot = await getInstalled(def.tool);
      const fact = computeApplicationFact({
        installedEntries: snapshot.entries,
        runnable: snapshot.runnable,
      });

      // info unknown → 拒绝（状态不可确认，fail-closed）
      if (fact.status === 'unknown') {
        return { ok: false, message: '无法确认安装状态，已阻止卸载' };
      }
      // info absent → 直接成功
      if (fact.status === 'absent') {
        return { ok: true };
      }

      // info 依赖扫描：有依赖者阻断（fail-closed，扫描异常也拒绝）
      let dependents: string[];
      try {
        dependents = await findDependents(def.tool);
      } catch (error) {
        return {
          ok: false,
          message: `无法确认安装状态，已阻止卸载：${error instanceof Error ? error.message : String(error)}`,
        };
      }
      if (dependents.length > 0) {
        return {
          ok: false,
          message: `存在依赖该工具的已安装工具，无法安全卸载：${dependents.join('、')}`,
        };
      }

      // info Windows 文件锁：目标可执行文件运行中时 mise 清理会失败（os error 5），先拦截给出可操作提示
      const runningPids = await findPids(this.executableNameOf(def));
      if (runningPids.length > 0) {
        return {
          ok: false,
          message: `${this.executableNameOf(def)} 正在运行（PID: ${runningPids.join(', ')}），请先关闭运行中的 CLI 终端后重试卸载`,
        };
      }

      // info 清理序列：mise unuse -g + mise uninstall --all + mise reshim
      try {
        await runMise(['unuse', '-g', def.tool]);
        await runMise(['uninstall', '--all', def.tool]);
        await runMise(['reshim']);
        ensureMiseShimHost();
      } catch (error) {
        return {
          ok: false,
          message: error instanceof Error ? error.message : String(error),
        };
      }

      // info 复验 absent：产物仍可探测 → 清理失败
      const after = await getInstalled(def.tool);
      if (after.entries.length > 0 || after.runnable) {
        return {
          ok: false,
          message: '卸载未完全生效，仍检测到残留，请稍后重试',
        };
      }
      this.emitChange({ toolId: name, action: 'remove' });
      return { ok: true };
    });
  }

  // info 获取已安装版本（mise ls --json 按 requested 匹配；返回 active 或唯一版本）
  async getInstalledVersion(
    name: string,
    opts?: {
      inject?: { getInstalled?: (tool: string) => Promise<InstalledSnapshot> };
    },
  ): Promise<string | null> {
    const def = (await this.getToolDefinitions()).find((d) => d.name === name);
    if (!def) return null;
    const getInstalled =
      opts?.inject?.getInstalled ??
      ((tool: string) => this.queryInstalled(tool));
    const snapshot = await getInstalled(def.tool);
    return this.pickReportedVersion(snapshot.entries) ?? null;
  }

  // info 获取最新版本（mise latest，TTL 缓存；失败不缓存 null）
  async getLatestVersion(
    name: string,
    opts?: {
      inject?: {
        runMise?: (args: string[], opts?: MiseRunOptions) => Promise<string>;
      };
    },
  ): Promise<string | null> {
    const def = (await this.getToolDefinitions()).find((d) => d.name === name);
    if (!def) return null;
    const cached = this.latestCache.get(def.tool);
    if (cached && cached.expiresAt > Date.now()) return cached.version;
    const runMise =
      opts?.inject?.runMise ??
      ((args: string[], mopts?: MiseRunOptions) => this.execMise(args, mopts));
    try {
      // info prerelease 查询线：latest 加 releaseAge 标志
      const includePrerelease = def.misePrerelease ?? false;
      const releaseAgeArgs = includePrerelease
        ? ['--minimum-release-age', '0s']
        : [];
      const stdout = await runMise(['latest', ...releaseAgeArgs, def.tool], {
        includePrerelease,
      });
      const version = stdout.trim() || null;
      this.latestCache.set(def.tool, {
        version,
        expiresAt: Date.now() + BinaryManagerClass.LATEST_TTL_MS,
      });
      return version;
    } catch {
      return null;
    }
  }

  // info 查询工具的运行时依赖者（卸载阻断预展示；未知 name 返回空）
  async getDependents(
    name: string,
    opts?: {
      inject?: { findDependents?: (tool: string) => Promise<string[]> };
    },
  ): Promise<string[]> {
    const def = (await this.getToolDefinitions()).find((d) => d.name === name);
    if (!def) return [];
    const findDependents =
      opts?.inject?.findDependents ?? installedRuntimeDependents;
    return findDependents(def.tool);
  }

  // info 全量工具应用事实快照（渲染层轮询用；TTL 缓存 + 在途去重）
  async getToolSnapshots(opts?: {
    inject?: {
      getInstalled?: (tool: string) => Promise<InstalledSnapshot>;
      getLatest?: (tool: string) => Promise<string | null>;
    };
  }): Promise<ToolSnapshotMap> {
    // info 注入分支（测试）绕过缓存，避免跨用例污染
    if (opts?.inject) {
      return this.buildToolSnapshots(opts.inject);
    }
    // info 命中未过期缓存直接返回（进入面板 / 多入口并发读取不重复 spawn）
    if (this.snapshotCache && this.snapshotCache.expiresAt > Date.now()) {
      return this.snapshotCache.result;
    }
    // info 已有在途查询则复用同一 Promise（并发去重）
    if (this.snapshotInflight) {
      return this.snapshotInflight;
    }
    // info 记录本次查询代数：失效后的旧结果不回写缓存
    const generation = this.snapshotGeneration;
    // info 构建快照并在完成后写入 TTL 缓存
    const task = this.buildToolSnapshots().then((result) => {
      if (this.snapshotGeneration === generation) {
        this.snapshotCache = { result, expiresAt: Date.now() + SNAPSHOT_TTL_MS };
      }
      return result;
    });
    this.snapshotInflight = task;
    // info 结算后清理在途标记（成功/失败都清，失败不缓存）
    task.then(
      () => {
        if (this.snapshotInflight === task) this.snapshotInflight = null;
      },
      () => {
        if (this.snapshotInflight === task) this.snapshotInflight = null;
      },
    );
    return task;
  }

  // info 构建全量快照（先受控并发取安装事实，再对已应用工具补最新版本）
  private async buildToolSnapshots(inject?: {
    getInstalled?: (tool: string) => Promise<InstalledSnapshot>;
    getLatest?: (tool: string) => Promise<string | null>;
  }): Promise<ToolSnapshotMap> {
    const defs = await this.getToolDefinitions();
    const result: ToolSnapshotMap = {};
    const getInstalled =
      inject?.getInstalled ??
      ((tool: string) => this.queryInstalled(tool));
    const getLatest =
      inject?.getLatest ??
      ((name: string) => this.getLatestVersion(name));
    // info 受控并发取安装事实：避免一次性并发起 10+ 个 mise 子进程打满主进程
    const snapshots = await mapWithConcurrency(
      defs,
      SNAPSHOT_QUERY_CONCURRENCY,
      async (def) => {
        const snapshot = await getInstalled(def.tool);
        const fact = computeApplicationFact({
          requestedVersion: def.requestedVersion,
          installedEntries: snapshot.entries,
          runnable: snapshot.runnable,
        });
        return {
          name: def.name,
          fact,
          version: this.pickReportedVersion(snapshot.entries),
        };
      },
    );
    // info 已安装工具补最新版本（latestVersion 走 TTL 缓存，受控并发，失败留空）
    const latestVersions = await mapWithConcurrency(
      snapshots,
      SNAPSHOT_QUERY_CONCURRENCY,
      async (item) => {
        if (item.fact.status !== 'applied') return undefined;
        try {
          return (await getLatest(item.name)) ?? undefined;
        } catch {
          // info 最新版本查询失败不影响安装事实
          return undefined;
        }
      },
    );
    snapshots.forEach((item, index) => {
      const latestVersion = latestVersions[index];
      result[item.name] = {
        fact: item.fact,
        version: item.version,
        ...(latestVersion ? { latestVersion } : {}),
      };
    });
    return result;
  }
}

export const BinaryManager = new BinaryManagerClass();
