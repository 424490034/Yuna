// src/main/utils/binary/BinaryManager.ts
// info 统一二进制工具生命周期管理器（首期接管编码 CLI 安装/升级/卸载/版本）
// info 以应用事实为唯一决策依据；解包器已改名 binaryUnpacker.ts（Task 1.5），本文件不与解包器重名
import { existsSync } from 'node:fs';
import { CODE_CLI_TOOL_PRESETS } from '../../../shared/data/presets/codeCliTools';
import { validateBinaryToolDefinition } from '../../../shared/data/presets/binaryTools';
import type { BinaryApplication, CustomToolDefinition } from '../../../shared/types/binary';
import { BinaryPreferenceStore } from '../nodeServer/store/ai/binaryPreference';
import { runMise, patchNpmNativeBinary } from '../aiRuntime/codeCli/packageManager';
import type { CodeCliToolPreset } from '../../../shared/types/codeCli';
import { installedRuntimeDependents } from './binaryDeps';
import { isValidSemver } from './binarySemver';
import { computeApplicationFact } from './binaryFacts';
import { MISE_NODE_VERSION, getMiseNodeExecutablePath, getMiseNodeBinDir } from './binaryEnv';

// info 工具 recipe：统一抽象（preset 映射 + 自定义工具并集）
export interface ToolRecipe {
  name: string;
  tool: string;
  requestedVersion?: string;
  // info preset 安装特性（preset 映射填充；自定义工具默认 npm 后端，三字段缺省）
  install?: 'npm' | 'registry';
  misePrerelease?: boolean;
  miseNpmShellOut?: boolean;
  // info 原 preset 引用（npmNativeBinary 补装等 preset 级特性用；自定义工具无 preset）
  preset?: CodeCliToolPreset;
}

// info mise 执行参数（透传 packageManager.runMise：超时 + 预发布 + shell-out + PATH 前置）
interface MiseRunOptions {
  timeoutMs?: number;
  includePrerelease?: boolean;
  shellOutNpm?: boolean;
  prependPath?: string;
}

// info preset 安装超时（对齐 packageManager.INSTALL_TIMEOUT_MS：大包 + runtime 首次下载）
const INSTALL_TIMEOUT_MS = 900_000;

// info 内部结构：安装查询结果
interface InstalledSnapshot {
  entries: { version: string; active?: boolean }[];
  runnable: boolean;
}

// info 已有 preset id 集合（自定义工具命名冲突校验用；显式 string 避免 Set<CodeCli> 与 string 入参 TS2345）
const PRESET_IDS = new Set<string>(CODE_CLI_TOOL_PRESETS.map((p) => p.id));

class BinaryManagerClass {
  // info 操作互斥链：串行化 install/upgrade/remove 等破坏性操作
  private opQueue: Promise<unknown> = Promise.resolve();

  // info 最新版本缓存 TTL（10min，对齐原版）
  private static readonly LATEST_TTL_MS = 10 * 60 * 1000;

  private latestCache = new Map<string, { version: string | null; expiresAt: number }>();

  // info 互斥执行：同一时刻仅一个破坏性操作运行
  runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.opQueue.then(fn, fn);
    this.opQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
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
    await BinaryPreferenceStore.setCustomTools(existing.filter((t) => t.name !== name));
  }

  // info 默认查询已安装（mise ls --json + 可运行探测）
  private async queryInstalled(tool: string): Promise<InstalledSnapshot> {
    try {
      const stdout = await this.execMise(['ls', '--json', tool]);
      const parsed = JSON.parse(stdout) as Record<string, Array<{ version?: string; active?: boolean }>>;
      const entries = Object.values(parsed).flat().filter((e) => e.version).map((e) => ({
        version: e.version as string,
        active: e.active,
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

  // info 计算 requested：targetVersion ?? definition.requestedVersion ?? 'latest'
  private computeRequested(def: ToolRecipe, targetVersion?: string): string {
    return targetVersion ?? def.requestedVersion ?? 'latest';
  }

  // info 安装/升级前置：requested 严格 semver 校验（latest 除外），非法版本拒绝（spec 版本感知契约）
  private assertValidRequested(requested: string): void {
    if (requested !== 'latest' && !isValidSemver(requested)) {
      throw new Error(`非法版本号: ${requested}`);
    }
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
      };
    },
  ): Promise<{ ok: boolean; message?: string; version?: string }> {
    return this.runExclusive(async () => {
      const def = (await this.getToolDefinitions()).find((d) => d.name === name);
      if (!def) return { ok: false, message: `未知的工具: ${name}` };
      const runMise = opts?.inject?.runMise ?? ((args: string[], mopts?: MiseRunOptions) => this.execMise(args, mopts));
      const getInstalled = opts?.inject?.getInstalled ?? ((tool: string) => this.queryInstalled(tool));
      const patchNativeBinary = opts?.inject?.patchNativeBinary ?? patchNpmNativeBinary;
      const requested = this.computeRequested(def, opts?.targetVersion);
      // info requested 严格 semver 校验（latest 除外）
      try {
        this.assertValidRequested(requested);
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
      const snapshot = await getInstalled(def.tool);
      const fact = computeApplicationFact({ requestedVersion: requested === 'latest' ? undefined : requested, installedEntries: snapshot.entries, runnable: snapshot.runnable });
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
        const releaseAgeArgs = includePrerelease ? ['--minimum-release-age', '0s'] : [];
        // info shell-out / registry 后端不进 use 命令的 runtime 参数（npm 包装 shim 或原生二进制）
        let runtimeBin: string | undefined;
        if (shellOutNpm) {
          // info 先确保 node runtime 就绪并返回其 bin 目录（prependPath 供 shell-out shim 解析 node/npm）
          if (!existsSync(getMiseNodeExecutablePath())) {
            await runMise(['use', '-g', '--pin', `node@${MISE_NODE_VERSION}`], { timeoutMs: INSTALL_TIMEOUT_MS });
          }
          runtimeBin = getMiseNodeBinDir();
        }
        const runtimeArgs = !isRegistry && !shellOutNpm ? [`node@${MISE_NODE_VERSION}`] : [];
        const spec = `${def.tool}@${requested}`;
        await runMise(
          ['use', '-g', ...releaseAgeArgs, ...runtimeArgs, spec],
          { timeoutMs: INSTALL_TIMEOUT_MS, includePrerelease, shellOutNpm, prependPath: runtimeBin },
        );
        await runMise(['reshim']);
        // info npm 后端 + npmNativeBinary：wrapper 的 bin 为 stub，需补装平台原生二进制（真实 CLI 才可运行）
        if (def.install === 'npm' && def.preset?.npmNativeBinary) {
          try {
            await patchNativeBinary(def.preset);
          } catch (error) {
            return { ok: false, message: `原生二进制补装失败：${error instanceof Error ? error.message : String(error)}` };
          }
        }
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
      // info 安装后复验：requested 命中
      const after = await getInstalled(def.tool);
      const afterFact = computeApplicationFact({ requestedVersion: requested === 'latest' ? undefined : requested, installedEntries: after.entries, runnable: after.runnable });
      if (afterFact.status !== 'applied') {
        return { ok: false, message: `安装验证失败：${name} 未按 ${requested} 就绪` };
      }
      // info 安装成功使 own latest 缓存失效（委托后 handler 不再调 packageManager.invalidateLatestVersionCache）
      this.latestCache.delete(def.tool);
      return { ok: true, version: after.entries[0]?.version };
    });
  }

  // info 升级工具（仅显式 targetVersion 时执行 mise prune 清理旧版本；无 target 时按 requested 安装最新或定向版本）
  async upgradeTool(
    name: string,
    opts?: {
      targetVersion?: string;
      inject?: {
        runMise?: (args: string[], opts?: MiseRunOptions) => Promise<string>;
        getInstalled?: (tool: string) => Promise<InstalledSnapshot>;
        patchNativeBinary?: (preset: CodeCliToolPreset) => Promise<void>;
      };
    },
  ): Promise<{ ok: boolean; message?: string; version?: string }> {
    return this.runExclusive(async () => {
      const def = (await this.getToolDefinitions()).find((d) => d.name === name);
      if (!def) return { ok: false, message: `未知的工具: ${name}` };
      const runMise = opts?.inject?.runMise ?? ((args: string[], mopts?: MiseRunOptions) => this.execMise(args, mopts));
      const getInstalled = opts?.inject?.getInstalled ?? ((tool: string) => this.queryInstalled(tool));
      const patchNativeBinary = opts?.inject?.patchNativeBinary ?? patchNpmNativeBinary;
      const requested = this.computeRequested(def, opts?.targetVersion);
      // info requested 严格 semver 校验（latest 除外）
      try {
        this.assertValidRequested(requested);
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
      // info 执行升级：mise use -g <runtime> <tool>@<requested> + 显式 target 时 prune 旧版本 + reshim
      try {
        // info preset 安装特性：npm 后端注入 node runtime；shell-out 单独就绪 runtime；prerelease 加 releaseAge 标志
        const includePrerelease = def.misePrerelease ?? false;
        const shellOutNpm = def.miseNpmShellOut ?? false;
        const isRegistry = def.install === 'registry';
        const releaseAgeArgs = includePrerelease ? ['--minimum-release-age', '0s'] : [];
        // info shell-out / registry 后端不进 use 命令的 runtime 参数（npm 包装 shim 或原生二进制）
        let runtimeBin: string | undefined;
        if (shellOutNpm) {
          // info 先确保 node runtime 就绪并返回其 bin 目录（prependPath 供 shell-out shim 解析 node/npm）
          if (!existsSync(getMiseNodeExecutablePath())) {
            await runMise(['use', '-g', '--pin', `node@${MISE_NODE_VERSION}`], { timeoutMs: INSTALL_TIMEOUT_MS });
          }
          runtimeBin = getMiseNodeBinDir();
        }
        const runtimeArgs = !isRegistry && !shellOutNpm ? [`node@${MISE_NODE_VERSION}`] : [];
        const spec = `${def.tool}@${requested}`;
        await runMise(
          ['use', '-g', ...releaseAgeArgs, ...runtimeArgs, spec],
          { timeoutMs: INSTALL_TIMEOUT_MS, includePrerelease, shellOutNpm, prependPath: runtimeBin },
        );
        if (opts?.targetVersion) {
          await runMise(['prune', def.tool]);
        }
        await runMise(['reshim']);
        // info npm 后端 + npmNativeBinary：升级后同样需补装平台原生二进制（wrapper bin 被 npm 重装覆盖为 stub）
        if (def.install === 'npm' && def.preset?.npmNativeBinary) {
          try {
            await patchNativeBinary(def.preset);
          } catch (error) {
            return { ok: false, message: `原生二进制补装失败：${error instanceof Error ? error.message : String(error)}` };
          }
        }
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
      // info 升级后复验：requested 命中
      const after = await getInstalled(def.tool);
      const afterFact = computeApplicationFact({ requestedVersion: requested === 'latest' ? undefined : requested, installedEntries: after.entries, runnable: after.runnable });
      if (afterFact.status !== 'applied') {
        return { ok: false, message: `升级验证失败：${name} 未按 ${requested} 就绪` };
      }
      // info 升级成功使 own latest 缓存失效（委托后 handler 不再调 packageManager.invalidateLatestVersionCache）
      this.latestCache.delete(def.tool);
      return { ok: true, version: after.entries[0]?.version };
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
      };
    },
  ): Promise<{ ok: boolean; message?: string }> {
    return this.runExclusive(async () => {
      const def = (await this.getToolDefinitions()).find((d) => d.name === name);
      if (!def) return { ok: false, message: `未知的工具: ${name}` };
      const runMise = opts?.inject?.runMise ?? ((args: string[]) => this.execMise(args));
      const getInstalled = opts?.inject?.getInstalled ?? ((tool: string) => this.queryInstalled(tool));
      const findDependents = opts?.inject?.findDependents ?? installedRuntimeDependents;

      // info 实时应用事实决策
      const snapshot = await getInstalled(def.tool);
      const fact = computeApplicationFact({ installedEntries: snapshot.entries, runnable: snapshot.runnable });

      // info conflict → 拒绝（多版本并存，无法安全确定卸载目标）
      if (fact.status === 'conflict') {
        return { ok: false, message: '检测到多个版本并存，无法安全卸载，请先手动清理' };
      }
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
        return { ok: false, message: `无法确认安装状态，已阻止卸载：${error instanceof Error ? error.message : String(error)}` };
      }
      if (dependents.length > 0) {
        return { ok: false, message: `存在依赖该工具的已安装工具，无法安全卸载：${dependents.join('、')}` };
      }

      // info 清理序列：mise unuse -g + mise uninstall --all + mise reshim
      try {
        await runMise(['unuse', '-g', def.tool]);
        await runMise(['uninstall', '--all', def.tool]);
        await runMise(['reshim']);
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }

      // info 复验 absent：产物仍可探测 → 清理失败
      const after = await getInstalled(def.tool);
      if (after.entries.length > 0 || after.runnable) {
        return { ok: false, message: '卸载未完全生效，仍检测到残留，请稍后重试' };
      }
      return { ok: true };
    });
  }

  // info 获取已安装版本（mise ls --json 按 requested 匹配；返回 active 或唯一版本）
  async getInstalledVersion(
    name: string,
    opts?: { inject?: { getInstalled?: (tool: string) => Promise<InstalledSnapshot> } },
  ): Promise<string | null> {
    const def = (await this.getToolDefinitions()).find((d) => d.name === name);
    if (!def) return null;
    const getInstalled = opts?.inject?.getInstalled ?? ((tool: string) => this.queryInstalled(tool));
    const snapshot = await getInstalled(def.tool);
    const active = snapshot.entries.find((e) => e.active);
    return active?.version ?? snapshot.entries[0]?.version ?? null;
  }

  // info 获取最新版本（mise latest，TTL 缓存；失败不缓存 null）
  async getLatestVersion(
    name: string,
    opts?: { inject?: { runMise?: (args: string[], opts?: MiseRunOptions) => Promise<string> } },
  ): Promise<string | null> {
    const def = (await this.getToolDefinitions()).find((d) => d.name === name);
    if (!def) return null;
    const cached = this.latestCache.get(def.tool);
    if (cached && cached.expiresAt > Date.now()) return cached.version;
    const runMise = opts?.inject?.runMise ?? ((args: string[], mopts?: MiseRunOptions) => this.execMise(args, mopts));
    try {
      // info prerelease 查询线：latest 加 releaseAge 标志（对齐 packageManager.getLatestVersion）
      const includePrerelease = def.misePrerelease ?? false;
      const releaseAgeArgs = includePrerelease ? ['--minimum-release-age', '0s'] : [];
      const stdout = await runMise(['latest', ...releaseAgeArgs, def.tool], { includePrerelease });
      const version = stdout.trim() || null;
      this.latestCache.set(def.tool, { version, expiresAt: Date.now() + BinaryManagerClass.LATEST_TTL_MS });
      return version;
    } catch {
      return null;
    }
  }

  // info 查询工具的运行时依赖者（卸载阻断预展示；未知 name 返回空）
  async getDependents(
    name: string,
    opts?: { inject?: { findDependents?: (tool: string) => Promise<string[]> } },
  ): Promise<string[]> {
    const def = (await this.getToolDefinitions()).find((d) => d.name === name);
    if (!def) return [];
    const findDependents = opts?.inject?.findDependents ?? installedRuntimeDependents;
    return findDependents(def.tool);
  }

  // info 全量工具应用事实快照（渲染层轮询用）
  async getToolSnapshots(opts?: {
    inject?: {
      getInstalled?: (tool: string) => Promise<InstalledSnapshot>;
      getLatest?: (tool: string) => Promise<string | null>;
    };
  }): Promise<Record<string, { fact: BinaryApplication; version?: string; latestVersion?: string }>> {
    const defs = await this.getToolDefinitions();
    const result: Record<string, { fact: BinaryApplication; version?: string; latestVersion?: string }> = {};
    const getInstalled = opts?.inject?.getInstalled ?? ((tool: string) => this.queryInstalled(tool));
    for (const def of defs) {
      const snapshot = await getInstalled(def.tool);
      const fact = computeApplicationFact({
        requestedVersion: def.requestedVersion,
        installedEntries: snapshot.entries,
        runnable: snapshot.runnable,
      });
      const active = snapshot.entries.find((e) => e.active);
      result[def.name] = {
        fact,
        version: active?.version ?? snapshot.entries[0]?.version,
      };
    }
    return result;
  }
}

export const BinaryManager = new BinaryManagerClass();
