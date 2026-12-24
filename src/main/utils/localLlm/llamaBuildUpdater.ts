/**
 * llama.cpp 构建自动更新：检查最新 b<N> 发布、git fast-forward、cmake 构建到新目录、
 * 冒烟测试新 llama-server、保存记录并在需要时切换构建。
 *
 * 来源与策略：GitHub releases（ggml-org/llama.cpp）取最大 b<N>，本地 checkout fast-forward 后
 * 按旧构建的 CMake 选项编译到 build-cuda-b<N>，不覆盖正在使用的构建。
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  LocalLlmBuildCleanupItem,
  LocalLlmBuildCleanupResult,
  LocalLlmBuildRecord,
  LocalLlmBuildUpdateCheck,
  LocalLlmBuildUpdateOutcome,
  LocalLlmBuildUpdateStatus,
} from '../../../shared/localLlm/llamaBuildUpdate';
import { resolveLlamaServer } from './LocalLlmBuildConfig';
import { readJson, writeJsonAtomic } from './adventureJsonFile';
import {
  buildConfigOf,
  cmakeArgsFromCache,
  findBuildDir,
  isUpstreamUrl,
  locateCheckout,
  parseBuild,
  parseRemotes,
  pickNewestBuildRelease,
  reserveBuildFolder,
} from './llamaBuildUpdaterHelpers';

// 命令结果
export interface CmdResult {
  code: number | null;
  stdout: string;
  output: string;
}

// 运行进程的选项
export interface RunProcessOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
  onLine: (line: string) => void;
  // 子进程句柄回调，便于取消
  onChild?: (child: { kill: () => void } | null) => void;
}

// 更新器依赖
export interface LlamaBuildUpdaterDeps {
  // 配置目录
  configDir: string;
  // 当前全局构建目录；null 表示使用模块随附构建
  getCurrentBuildDirectory: () => string | null;
  // 模型固定构建目录（清理时保护）
  getPinnedBuildDirectories: () => string[];
  // 设置全局构建目录（切换）
  setBuildDirectory: (directory: string | null) => Promise<unknown>;
  // 可注入的进程与网络
  fetchImpl?: typeof fetch;
  runGit?: (args: string[], cwd: string) => Promise<CmdResult>;
  runProcess?: (
    command: string,
    args: string[],
    options: RunProcessOptions,
  ) => Promise<CmdResult>;
  runExe?: (exe: string, args: string[], cwd: string) => Promise<CmdResult>;
  exists?: (p: string) => boolean;
  readText?: (p: string) => Promise<string>;
  mkdir?: (p: string) => Promise<void>;
  env?: () => NodeJS.ProcessEnv;
  now?: () => number;
  dirSize?: (p: string) => Promise<number>;
}

// 更新计划
interface UpdatePlan {
  target: number;
  tag: string;
  checkout: string;
  parent: string;
  remote: string;
  cacheText: string;
  exeRel: string;
  config: string;
  cmake: string;
  oldDevices: number;
}

// 最新发布查询的地址
const RELEASES_URL = 'https://api.github.com/repos/ggml-org/llama.cpp/releases';
// 最多查看的发布页数
const RELEASE_PAGES = 3;
// 最多保留的日志行数
const LOG_MAX = 300;

// 默认进程执行
function defaultRunProcess(
  command: string,
  args: string[],
  options: RunProcessOptions,
): Promise<CmdResult> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const out: string[] = [];
    const all: string[] = [];
    options.onChild?.({
      kill: () => {
        try {
          child.kill();
        } catch {
          // 忽略
        }
      },
    });
    const feed = (chunk: Buffer, isOut: boolean): void => {
      const text = chunk.toString('utf8');
      all.push(text);
      if (isOut) out.push(text);
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) options.onLine(line);
      }
    };
    child.stdout.on('data', (chunk: Buffer) => feed(chunk, true));
    child.stderr.on('data', (chunk: Buffer) => feed(chunk, false));
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // 忽略
      }
    }, options.timeoutMs);
    child.on('error', () => {
      clearTimeout(timer);
      options.onChild?.(null);
      resolve({ code: null, stdout: out.join(''), output: all.join('') });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      options.onChild?.(null);
      resolve({ code, stdout: out.join(''), output: all.join('') });
    });
  });
}

// 默认运行可执行文件
function defaultRunExe(exe: string, args: string[], cwd: string): Promise<CmdResult> {
  return defaultRunProcess(exe, args, {
    cwd,
    env: process.env,
    timeoutMs: 30000,
    onLine: () => undefined,
  });
}

// 默认执行 git
function defaultRunGit(args: string[], cwd: string): Promise<CmdResult> {
  return defaultRunProcess('git', args, {
    cwd,
    env: process.env,
    timeoutMs: 10 * 60 * 1000,
    onLine: () => undefined,
  });
}

// 递归统计目录大小
async function dirSizeOf(dir: string): Promise<number> {
  let total = 0;
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += await dirSizeOf(full);
    else if (entry.isFile()) total += await fs.stat(full).then((s) => s.size).catch(() => 0);
  }
  return total;
}

// 从 --list-devices 输出中数出设备数量
function countDevices(output: string): number {
  let count = 0;
  for (const line of output.split(/\r?\n/)) {
    if (/^\s*[A-Za-z][\w-]*\d+:\s*.+?\(\d+\s*MiB,\s*\d+\s*MiB free\)/.test(line)) count += 1;
  }
  return count;
}

// llama.cpp 构建更新器
export class LlamaBuildUpdater {
  // 构建记录
  private records: LocalLlmBuildRecord[] = [];
  // 记录是否已读取
  private loaded = false;
  // 是否正在更新
  private running = false;
  // 当前步骤
  private step = '';
  // 最近结果
  private outcome: LocalLlmBuildUpdateOutcome | null = null;
  // 日志
  private log: string[] = [];
  // 是否取消
  private cancelled = false;
  // 当前是否可取消（cmake 阶段）
  private cancelable = false;
  // 当前子进程
  private proc: { kill: () => void } | null = null;
  // 默认实现
  private readonly exists: (p: string) => boolean;
  private readonly readText: (p: string) => Promise<string>;
  private readonly mkdir: (p: string) => Promise<void>;
  private readonly runGit: (args: string[], cwd: string) => Promise<CmdResult>;
  private readonly runProcess: (
    command: string,
    args: string[],
    options: RunProcessOptions,
  ) => Promise<CmdResult>;
  private readonly runExe: (exe: string, args: string[], cwd: string) => Promise<CmdResult>;
  private readonly env: () => NodeJS.ProcessEnv;
  private readonly now: () => number;
  private readonly dirSize: (p: string) => Promise<number>;

  constructor(private readonly deps: LlamaBuildUpdaterDeps) {
    this.exists = deps.exists ?? existsSync;
    this.readText = deps.readText ?? ((p) => fs.readFile(p, 'utf8'));
    this.mkdir = deps.mkdir ?? ((p) => fs.mkdir(p).then(() => undefined));
    this.runGit = deps.runGit ?? defaultRunGit;
    this.runProcess = deps.runProcess ?? defaultRunProcess;
    this.runExe = deps.runExe ?? defaultRunExe;
    this.env = deps.env ?? (() => process.env);
    this.now = deps.now ?? Date.now;
    this.dirSize = deps.dirSize ?? dirSizeOf;
  }

  // 记录文件路径
  private recordsPath(): string {
    return path.join(this.deps.configDir, 'llama-build-updates.json');
  }

  // 读取构建记录；上次中断的 building 记录标记为 failed
  async init(): Promise<void> {
    if (this.loaded) return;
    const raw = await readJson<unknown>(this.recordsPath(), []);
    this.records = Array.isArray(raw)
      ? (raw as LocalLlmBuildRecord[]).filter(
          (item) =>
            item &&
            typeof item.dir === 'string' &&
            typeof item.build === 'number' &&
            typeof item.state === 'string',
        )
      : [];
    this.loaded = true;
    let changed = false;
    this.records = this.records.map((record) => {
      if (record.state === 'building') {
        changed = true;
        return { ...record, state: 'failed' as const, note: '应用在构建期间关闭，构建已中断。' };
      }
      return record;
    });
    if (changed) await this.saveRecords();
  }

  // 保存构建记录
  private async saveRecords(): Promise<void> {
    await writeJsonAtomic(this.recordsPath(), this.records);
  }

  // 更新或新增记录
  private async saveRecord(record: LocalLlmBuildRecord): Promise<void> {
    const lower = (p: string): string => path.resolve(p).toLowerCase();
    this.records = [
      record,
      ...this.records.filter((item) => lower(item.dir) !== lower(record.dir)),
    ];
    await this.saveRecords();
  }

  // 状态快照
  status(): LocalLlmBuildUpdateStatus {
    return {
      running: this.running,
      step: this.step,
      outcome: this.outcome,
      log: [...this.log],
      records: [...this.records],
    };
  }

  // 追加日志
  private addLog(line: string): void {
    this.log.push(line);
    if (this.log.length > LOG_MAX) this.log = this.log.slice(-LOG_MAX);
  }

  // 读取最新 b<N> 发布
  private async fetchNewest(): Promise<{ tag: string; build: number } | null> {
    const fetchImpl = this.deps.fetchImpl ?? fetch;
    let best: { tag: string; build: number } | null = null;
    for (let page = 1; page <= RELEASE_PAGES; page += 1) {
      const response = await fetchImpl(`${RELEASES_URL}?per_page=100&page=${page}`, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'yuna-local-llm',
          'X-GitHub-Api-Version': '2022-11-28',
        },
      });
      if (!response.ok) break;
      const list: unknown = await response.json();
      const found = pickNewestBuildRelease(list);
      if (found && (!best || found.build > best.build)) best = found;
      if (!Array.isArray(list) || list.length === 0) break;
    }
    return best;
  }

  // 检查是否有可用更新
  async checkNow(): Promise<LocalLlmBuildUpdateCheck> {
    const empty: LocalLlmBuildUpdateCheck = {
      installedBuild: null,
      installedCommit: null,
      exePath: null,
      checkout: null,
      newest: null,
      updateAvailable: false,
      problem: null,
    };
    const buildDirectory = this.deps.getCurrentBuildDirectory();
    if (!buildDirectory) {
      return {
        ...empty,
        problem:
          '当前使用模块随附的 llama.cpp 构建，无法自动更新。请先在“llama.cpp 构建目录”窗口选择自定义构建目录。',
      };
    }
    const exe = resolveLlamaServer(buildDirectory);
    if (!exe) {
      return { ...empty, problem: '当前构建目录中没有找到 llama-server。' };
    }
    const version = await this.runExe(exe, ['--version'], path.dirname(exe));
    const installed = parseBuild(version.output);
    const buildFolder = findBuildDir(path.dirname(exe), this.exists);
    if (!buildFolder) {
      return {
        ...empty,
        installedBuild: installed.build,
        installedCommit: installed.commit,
        exePath: exe,
        problem: '当前 llama-server 没有构建目录（上方没有 CMakeCache.txt），无法在这里更新。',
      };
    }
    const cacheText = await this.readText(path.join(buildFolder, 'CMakeCache.txt')).catch(() => '');
    const located = locateCheckout(exe, this.exists, cacheText);
    if ('error' in located) {
      return {
        ...empty,
        installedBuild: installed.build,
        installedCommit: installed.commit,
        exePath: exe,
        problem: located.error,
      };
    }
    let problem: string | null = null;
    const shallow = await this.runGit(['rev-parse', '--is-shallow-repository'], located.checkout);
    if (shallow.code !== 0) {
      problem = 'git 无法读取 llama.cpp 源码目录。';
    } else if (shallow.stdout.trim() === 'true') {
      problem = 'llama.cpp 源码是浅克隆，构建编号会不准确。请先完整克隆（git fetch --unshallow）。';
    }
    const branchRun = await this.runGit(
      ['symbolic-ref', '--short', '-q', 'HEAD'],
      located.checkout,
    );
    if (!problem && (branchRun.code !== 0 || !branchRun.stdout.trim())) {
      problem = 'llama.cpp 源码不在分支上（detached HEAD）。请先检出分支。';
    }
    const dirty = await this.runGit(
      ['status', '--porcelain', '--untracked-files=no'],
      located.checkout,
    );
    if (!problem && dirty.stdout.trim()) {
      problem = 'llama.cpp 源码有未提交修改。请先提交或暂存后再更新。';
    }
    const remotesRun = await this.runGit(['remote', '-v'], located.checkout);
    const remotes = parseRemotes(remotesRun.stdout);
    if (!problem && ![...remotes.values()].some((url) => isUpstreamUrl(url))) {
      problem = 'llama.cpp 源码没有指向 ggml-org/llama.cpp 的 remote（例如 upstream）。';
    }
    let newest: { tag: string; build: number } | null = null;
    try {
      newest = await this.fetchNewest();
    } catch {
      newest = null;
    }
    if (!newest) {
      problem ??= '无法获取 llama.cpp 最新发布。';
    }
    const updateAvailable =
      problem === null &&
      newest !== null &&
      installed.build !== null &&
      newest.build > installed.build;
    return {
      installedBuild: installed.build,
      installedCommit: installed.commit,
      exePath: exe,
      checkout: located.checkout,
      newest,
      updateAvailable,
      problem,
    };
  }

  // 开始更新到指定构建编号
  async start(build: number): Promise<LocalLlmBuildUpdateStatus> {
    if (this.running) throw new Error('已有更新在运行。');
    if (!Number.isSafeInteger(build) || build <= 0) throw new Error('无效的更新请求。');
    const check = await this.checkNow();
    if (check.problem) throw new Error(check.problem);
    if (!check.newest) throw new Error('无法获取 llama.cpp 最新发布。');
    if (check.newest.build !== build) {
      throw new Error(`最新发布现在是 ${check.newest.tag}，不是 b${build}。请重新检查。`);
    }
    if (!check.updateAvailable) throw new Error('当前构建已经是最新发布。');
    const checkout = check.checkout as string;
    const exe = check.exePath as string;
    const buildFolder = findBuildDir(path.dirname(exe), this.exists) as string;
    const cacheText = await this.readText(path.join(buildFolder, 'CMakeCache.txt')).catch(() => '');
    const cm = cmakeArgsFromCache(cacheText, checkout, '');
    if ('error' in cm) throw new Error(cm.error);
    const remotesRun = await this.runGit(['remote', '-v'], checkout);
    const remotes = parseRemotes(remotesRun.stdout);
    const remote = [...remotes.entries()].find(([, url]) => isUpstreamUrl(url))?.[0];
    if (!remote) throw new Error('llama.cpp 源码没有指向 ggml-org/llama.cpp 的 remote。');
    const exeRelDir = path.relative(buildFolder, path.dirname(exe));
    const { config, exeRel } = buildConfigOf(
      exeRelDir,
      cm.generator.multiConfig,
      cm.buildType,
    );
    const cmake = cm.cmake && this.exists(cm.cmake) ? cm.cmake : 'cmake';
    const devices = await this.runExe(exe, ['--list-devices'], path.dirname(exe));
    const plan: UpdatePlan = {
      target: build,
      tag: check.newest.tag,
      checkout,
      parent: path.dirname(buildFolder),
      remote,
      cacheText,
      exeRel,
      config,
      cmake,
      oldDevices: countDevices(devices.output),
    };
    this.running = true;
    this.cancelled = false;
    this.outcome = null;
    this.log = [];
    this.step = '准备更新';
    void this.run(plan);
    return this.status();
  }

  // 执行更新
  private async run(plan: UpdatePlan): Promise<void> {
    const warnings: string[] = [];
    let record: LocalLlmBuildRecord | null = null;
    try {
      this.step = `获取 ${plan.tag}`;
      const tagRef = `refs/tags/${plan.tag}`;
      await this.gitOk(
        ['fetch', '--no-tags', '--', plan.remote, `${tagRef}:${tagRef}`],
        plan.checkout,
        '获取标签',
      );
      const ancestor = await this.runGit(
        ['merge-base', '--is-ancestor', 'HEAD', tagRef],
        plan.checkout,
      );
      if (ancestor.code !== 0) {
        throw new Error(`本地分支包含 ${plan.tag} 没有的提交，无法 fast-forward。`);
      }
      this.step = `切换到 ${plan.tag}`;
      await this.gitOk(['merge', '--ff-only', tagRef], plan.checkout, 'fast-forward');
      const commit = (
        await this.gitOk(['rev-parse', '--short=9', 'HEAD'], plan.checkout, '读取 commit')
      ).stdout.trim();
      const countRun = await this.runGit(['rev-list', '--count', 'HEAD'], plan.checkout);
      const buildNo = Number(countRun.stdout.trim());
      if (!Number.isSafeInteger(buildNo) || buildNo <= 0) {
        throw new Error('无法读取当前源码的构建编号。');
      }
      this.step = '创建新构建目录';
      const dir = await reserveBuildFolder(plan.parent, buildNo, this.mkdir);
      const cm = cmakeArgsFromCache(plan.cacheText, plan.checkout, dir);
      if ('error' in cm) throw new Error(cm.error);
      record = {
        dir,
        exeDir: path.join(dir, plan.exeRel),
        build: buildNo,
        tag: plan.tag,
        commit,
        state: 'building',
        note: '',
        createdAt: this.now(),
      };
      await this.saveRecord(record);
      const env = { ...this.env(), MSBUILDDISABLENODEREUSE: '1' };
      this.cancelable = true;
      this.step = '配置 (cmake)';
      const configured = await this.runCmake(plan.cmake, cm.args, plan.checkout, env, 30 * 60 * 1000);
      if (this.cancelled) return await this.endCancelled(record, warnings);
      if (configured.code !== 0) {
        throw new Error(`cmake 配置失败（${configured.code ?? '未正常结束'}）。请查看日志。`);
      }
      this.step = '构建 llama-server (cmake --build)';
      const built = await this.runCmake(
        plan.cmake,
        ['--build', dir, '--config', plan.config, '--target', 'llama-server', '-j'],
        plan.checkout,
        env,
        4 * 60 * 60 * 1000,
      );
      if (this.cancelled) return await this.endCancelled(record, warnings);
      if (built.code !== 0) {
        throw new Error(`构建失败（${built.code ?? '未正常结束'}）。请查看日志。`);
      }
      this.cancelable = false;
      this.step = '测试新构建';
      const why = await this.smokeTest(record.exeDir, buildNo, plan.oldDevices);
      if (why) throw new Error(why);
      record = { ...record, state: 'ready', note: warnings.join(' ') };
      await this.saveRecord(record);
      this.outcome = {
        ok: true,
        message: `构建 ${buildNo} 已就绪（${dir}）。可以在“llama.cpp 构建目录”窗口切换使用；正在使用的构建保持不变。`,
        warnings,
        build: record,
      };
      this.addLog(`== ${this.outcome.message}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (record) {
        record = { ...record, state: 'failed', note: message };
        await this.saveRecord(record).catch(() => undefined);
      }
      this.outcome = {
        ok: false,
        message: record
          ? `${message} 应用继续使用原来的构建。`
          : message,
        warnings,
        build: record,
      };
      this.addLog(`!! ${this.outcome.message}`);
    } finally {
      this.running = false;
      this.cancelable = false;
      this.proc = null;
      this.step = '';
    }
  }

  // 运行 git 并在失败时抛错
  private async gitOk(args: string[], cwd: string, what: string): Promise<CmdResult> {
    const result = await this.runGit(args, cwd);
    if (result.code !== 0) {
      throw new Error(`${what}失败：${result.output.trim().slice(-300)}`);
    }
    return result;
  }

  // 运行 cmake
  private async runCmake(
    cmake: string,
    args: string[],
    cwd: string,
    env: NodeJS.ProcessEnv,
    timeoutMs: number,
  ): Promise<CmdResult> {
    if (this.cancelled) return { code: null, stdout: '', output: '' };
    this.addLog(`> ${cmake} ${args.join(' ')}`);
    const child = this.runProcess(cmake, args, {
      cwd,
      env,
      timeoutMs,
      onLine: (line) => this.addLog(line),
      onChild: (childHandle) => {
        this.proc = childHandle;
      },
    });
    const result = await child;
    this.proc = null;
    return result;
  }

  // 取消后的收尾：删除半成品目录并记录 cancelled
  private async endCancelled(record: LocalLlmBuildRecord, warnings: string[]): Promise<void> {
    this.cancelable = false;
    this.step = '移除未完成的构建目录';
    await fs.rm(record.dir, { recursive: true, force: true }).catch(() => undefined);
    await this.saveRecord({ ...record, state: 'cancelled', note: '已取消。' });
    this.outcome = {
      ok: false,
      message: '更新已取消。应用继续使用原来的构建。',
      warnings,
      build: null,
    };
    this.addLog(`!! ${this.outcome.message}`);
  }

  // 测试新构建：版本号与设备数量
  private async smokeTest(exeDir: string, build: number, oldDevices: number): Promise<string | null> {
    const exe = path.join(exeDir, 'llama-server.exe');
    if (!this.exists(exe)) {
      return `构建完成但没有找到 ${exe}。`;
    }
    const ver = await this.runExe(exe, ['--version'], exeDir);
    this.addLog(ver.output.trim());
    if (ver.code !== 0) {
      return `新的 llama-server --version 失败（${ver.code ?? '未正常结束'}）。`;
    }
    const got = parseBuild(ver.output).build;
    if (got !== build) {
      return `新的 llama-server 报告构建 ${got ?? '未知'}，而不是 ${build}。`;
    }
    const dev = await this.runExe(exe, ['--list-devices'], exeDir);
    this.addLog(dev.output.trim());
    if (dev.code !== 0) {
      return `新的 llama-server --list-devices 失败（${dev.code ?? '未正常结束'}）。`;
    }
    const n = countDevices(dev.output);
    if (n < oldDevices) {
      return `新的 llama-server 只看到 ${n} 个 GPU 设备，而当前构建看到 ${oldDevices} 个。`;
    }
    return null;
  }

  // 取消正在进行的 cmake 构建
  cancel(): boolean {
    if (!this.running || !this.cancelable) return false;
    this.cancelled = true;
    this.proc?.kill();
    this.addLog('!! 正在取消…');
    return true;
  }

  // 切换到已就绪的构建
  async switchTo(dir: string): Promise<{ ok: boolean; error?: string }> {
    const record = this.records.find(
      (item) => path.resolve(item.dir).toLowerCase() === path.resolve(dir).toLowerCase(),
    );
    if (!record || record.state !== 'ready') {
      return { ok: false, error: '这个构建不是已完成并测试过的构建。' };
    }
    try {
      await this.deps.setBuildDirectory(record.dir);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  // 列出可清理的旧构建
  async cleanupList(): Promise<LocalLlmBuildCleanupItem[]> {
    const current = this.deps.getCurrentBuildDirectory();
    const pinned = new Set(
      this.deps.getPinnedBuildDirectories().map((dir) => path.resolve(dir).toLowerCase()),
    );
    const items: LocalLlmBuildCleanupItem[] = [];
    for (const record of this.records) {
      const lower = path.resolve(record.dir).toLowerCase();
      if (record.state === 'building') continue;
      if (current && path.resolve(current).toLowerCase() === lower) continue;
      if (pinned.has(lower)) continue;
      if (!this.exists(record.dir)) continue;
      items.push({
        dir: record.dir,
        build: record.build,
        state: record.state,
        sizeBytes: await this.dirSize(record.dir).catch(() => 0),
      });
    }
    return items;
  }

  // 清理旧构建目录
  async cleanup(dirs: string[]): Promise<LocalLlmBuildCleanupResult> {
    const current = this.deps.getCurrentBuildDirectory();
    const pinned = new Set(
      this.deps.getPinnedBuildDirectories().map((dir) => path.resolve(dir).toLowerCase()),
    );
    const removed: string[] = [];
    const failed: { dir: string; error: string }[] = [];
    for (const dir of dirs) {
      const lower = path.resolve(dir).toLowerCase();
      if (current && path.resolve(current).toLowerCase() === lower) {
        failed.push({ dir, error: '正在使用这个构建。' });
        continue;
      }
      if (pinned.has(lower)) {
        failed.push({ dir, error: '有模型固定使用这个构建。' });
        continue;
      }
      try {
        await fs.rm(dir, { recursive: true, force: true });
        this.records = this.records.filter(
          (item) => path.resolve(item.dir).toLowerCase() !== lower,
        );
        removed.push(dir);
      } catch (error) {
        failed.push({ dir, error: error instanceof Error ? error.message : String(error) });
      }
    }
    if (removed.length > 0) await this.saveRecords();
    return { removed, failed };
  }
}
