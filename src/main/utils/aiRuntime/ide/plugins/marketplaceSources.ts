/**
 * marketplaceSources — 市场源解析与物化（github/git/url/file/directory 五种源）
 *
 * 职责：
 *   1. parseMarketplaceInput：把用户输入解析为结构化源（SSH/HTTPS git/直链/本地路径/owner/repo；
 *      `git+https://...?path=&ref=` 识别为官方 dsh git 市场 index 地址）
 *   2. cloneRepo（simple-git，--depth 1 + 可选 branch）与 downloadFile（fetch 直链）
 *   3. materializeMarketplaceSourceToTemp：把任意源物化为可读清单（远程源落临时目录，用完清理；
 *      下载内容若为官方 format:1 市场 index 就地转换为内核 marketplace.json）
 *
 * 副作用（git/网络）集中在本模块，便于测试 mock。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { simpleGit } from 'simple-git';
import { resolveDownloadProxyEnvOverrides } from '../../core/downloadProxyStore';
import { resolveDownloadProxyFetch } from '../../core/downloadProxyFetch';
import { buildGitChildEnv } from '../../../git/gitEnvSanitizer';
import { formatGitError } from './marketplaceErrors';
import {
  readJsonFile,
  resolveMarketplaceManifestPathSync,
  writeJsonAtomic,
} from './pluginFs';
import { isGitPrefixedSource, normalizeGitPrefixedSource } from './pluginSourceCore';
import {
  indexToMarketplaceManifestData,
  isMarketIndexValue,
  parseMarketIndex,
} from './pluginMarketIndexCore';

export { formatGitError, toErrorMessage } from './marketplaceErrors';

/** 市场源结构（kind 决定物化方式） */
export type MarketplaceSource =
  | { kind: 'directory'; path: string; raw: string }
  | { kind: 'file'; path: string; raw: string }
  | { kind: 'url'; url: string; raw: string }
  | { kind: 'github'; repo: string; ref?: string; raw: string }
  | { kind: 'git'; url: string; ref?: string; path?: string; raw: string };

/** 物化结果（临时产物由 cleanup 释放；本地源 isTemp=false） */
export interface MaterializedMarketplaceSource {
  /** 市场清单文件绝对路径 */
  manifestPath: string;
  /** 市场内容位置（目录或清单文件路径） */
  installLocation: string;
  /** 是否临时产物（需要清理） */
  isTemp: boolean;
  /** 清理临时产物（本地源为空操作） */
  cleanup: () => void;
}

/** 名称转安全 slug（目录/文件名用） */
export function sanitizeSlug(value: string): string {
  const cleaned = String(value ?? '')
    .trim()
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'plugin';
}

/**
 * 解析市场源输入（五种源）
 * 优先级：SSH git → http(s)（.git//_git 判 git；github.com 判 github；其余 url）→ 本地路径 → owner/repo
 */
export async function parseMarketplaceInput(input: string): Promise<MarketplaceSource> {
  const trimmed = String(input ?? '').trim();
  if (!trimmed) {
    throw new Error('Marketplace source cannot be empty.');
  }

  // info git: 前缀：去掉前缀并按地址形态归类（GitHub 简写补齐 HTTPS）
  if (isGitPrefixedSource(trimmed)) {
    const normalized = normalizeGitPrefixedSource(trimmed);
    if (!normalized) {
      throw new Error('Git source cannot be empty.');
    }
    const githubRepo = githubRepoFromGitUrl(normalized.url);
    if (githubRepo) {
      return { kind: 'github', repo: githubRepo, ref: normalized.ref, raw: trimmed };
    }
    return { kind: 'git', url: normalized.url, ref: normalized.ref, raw: trimmed };
  }

  // info SSH 形式 git 地址（git@host:path[#ref]）
  const sshMatch = trimmed.match(/^([a-zA-Z0-9._-]+@[^:]+:.+?(?:\.git)?)(#(.+))?$/);
  if (sshMatch?.[1]) {
    return {
      kind: 'git',
      url: sshMatch[1],
      ref: sshMatch[3] ? String(sshMatch[3]).trim() : undefined,
      raw: trimmed,
    };
  }

  // info 官方 dsh git 市场 index 地址（git+https://host/repo.git?path=index.json&ref=main）
  if (/^git\+https:\/\//i.test(trimmed)) {
    const [base, query = ''] = trimmed.slice(4).split('?');
    const params = new URLSearchParams(query);
    const indexPath = params.get('path') ?? undefined;
    if (indexPath && (path.isAbsolute(indexPath) || indexPath.split(/[/\\]/).includes('..'))) {
      throw new Error(`Git marketplace index path escapes the repository: ${indexPath}`);
    }
    return {
      kind: 'git',
      url: base,
      ref: params.get('ref') ?? undefined,
      ...(indexPath ? { path: indexPath } : {}),
      raw: trimmed,
    };
  }

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    const fragmentMatch = trimmed.match(/^([^#]+)(#(.+))?$/);
    const urlWithoutFragment = fragmentMatch?.[1] || trimmed;
    const ref = fragmentMatch?.[3] ? String(fragmentMatch[3]).trim() : undefined;
    // info 显式 .json 直链按清单文件下载；其余 http(s) 仓库地址（含 GitLab/Bitbucket）一律按 git 克隆
    if (urlWithoutFragment.toLowerCase().endsWith('.json')) {
      return { kind: 'url', url: urlWithoutFragment, raw: trimmed };
    }
    try {
      const url = new URL(urlWithoutFragment);
      if (url.hostname === 'github.com' || url.hostname === 'www.github.com') {
        const match = url.pathname.match(/^\/([^/]+\/[^/]+?)(\/|\.git|$)/);
        if (match?.[1]) {
          return { kind: 'github', repo: match[1], ref, raw: trimmed };
        }
      }
    } catch {
      // info URL 解析失败按 git 地址处理
    }
    return { kind: 'git', url: urlWithoutFragment, ref, raw: trimmed };
  }

  // info 本地路径（含 Windows 盘符与 ~ 家目录展开）
  const isWindowsPath =
    process.platform === 'win32' && (trimmed.startsWith('.\\') || trimmed.startsWith('..\\') || /^[a-zA-Z]:[/\\]/.test(trimmed));
  if (trimmed.startsWith('./') || trimmed.startsWith('../') || trimmed.startsWith('/') || trimmed.startsWith('~') || isWindowsPath) {
    const resolved = path.resolve(trimmed.startsWith('~') ? path.join(os.homedir(), trimmed.slice(1)) : trimmed);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Path does not exist: ${resolved}`);
    }
    const stats = fs.statSync(resolved);
    if (stats.isDirectory()) {
      return { kind: 'directory', path: resolved, raw: trimmed };
    }
    if (stats.isFile()) {
      if (!resolved.toLowerCase().endsWith('.json')) {
        throw new Error(`Marketplace file must be a .json file: ${resolved}`);
      }
      return { kind: 'file', path: resolved, raw: trimmed };
    }
    throw new Error(`Unsupported path source: ${resolved}`);
  }

  // info owner/repo[#ref] 简写（@scope 与含冒号的包名除外）
  if (trimmed.includes('/') && !trimmed.startsWith('@') && !trimmed.includes(':')) {
    const fragmentMatch = trimmed.match(/^([^#@]+)(?:[#@](.+))?$/);
    const repo = fragmentMatch?.[1] ? String(fragmentMatch[1]).trim() : '';
    if (repo) {
      return {
        kind: 'github',
        repo,
        ref: fragmentMatch?.[2] ? String(fragmentMatch[2]).trim() : undefined,
        raw: trimmed,
      };
    }
  }

  throw new Error('Unsupported marketplace source. Use owner/repo, a Git URL, a marketplace.json URL, or a local path.');
}

/** 从 GitHub URL 中提取 owner/repo（非 GitHub 返回 null） */
function githubRepoFromGitUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== 'github.com' && parsed.hostname !== 'www.github.com') {
      return null;
    }
    const match = parsed.pathname.match(/^\/([^/]+\/[^/]+?)(?:\.git)?\/?$/);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

/** 浅克隆仓库（--depth 1，ref 存在时指定 --branch） */
export async function cloneRepo(source: { kind: 'github' | 'git'; repo?: string; url?: string; ref?: string }, targetDir: string): Promise<void> {
  const repoUrl = source.kind === 'github' ? `https://github.com/${source.repo}.git` : String(source.url ?? '');
  if (!repoUrl) {
    throw new Error('Git clone requires a repository URL.');
  }
  const args = ['--depth', '1'];
  if (source.ref?.trim()) {
    args.push('--branch', source.ref.trim());
  }
  try {
    // info 平台 git 子进程环境隔离：剥离宿主 IDE 会话注入变量（GIT_ASKPASS/PAGER 等，见 gitEnvSanitizer），
    // info 本地下载代理启用时叠加注入代理环境（git 走 http(s)/ALL_PROXY 环境链）
    const proxyEnv = resolveDownloadProxyEnvOverrides();
    await simpleGit()
      .env(buildGitChildEnv(proxyEnv))
      .clone(repoUrl, targetDir, args);
  } catch (error) {
    throw new Error(formatGitError(error, 'Git command failed'));
  }
}

/**
 * 读取工作目录当前提交号（未初始化 git 或读取失败返回 null）
 *
 * 安装时可锁定源提交，便于复现安装内容与升级比对。
 * 先做 `.git` 存在性判断：普通目录不启动 git 子进程，避免无谓开销。
 *
 * @param workDir 仓库工作目录
 * @returns 提交号；不可用为 null
 */
export async function readRepositoryHeadCommit(workDir: string): Promise<string | null> {
  try {
    // info `.git` 可能是目录（普通仓库）或文件（worktree/submodule），两者都视为 git 仓库
    if (!fs.existsSync(path.join(workDir, '.git'))) {
      return null;
    }
    const commit = await simpleGit(workDir).revparse(['HEAD']);
    const trimmed = commit.trim();
    return trimmed || null;
  } catch {
    return null;
  }
}

/** 下载远程清单文件（非 2xx 抛错；落盘前确保父目录存在） */export async function downloadFile(url: string, targetFile: string): Promise<void> {
  const fetchImpl = await resolveDownloadProxyFetch(globalThis.fetch);
  const response = await fetchImpl(url);
  if (!response.ok) {
    throw new Error(`Failed to download marketplace (${response.status} ${response.statusText}).`);
  }
  const ab = await response.arrayBuffer();
  fs.mkdirSync(path.dirname(targetFile), { recursive: true });
  fs.writeFileSync(targetFile, Buffer.from(ab));
}

/** 创建临时目录（唯一前缀） */
export function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`));
}

export {
  cleanupMarketplaceReplacementResidues,
  cleanupReplacementResiduesForTarget,
  copyPathReplacing,
} from './marketplaceReplace';

/** 由市场源推导 index 校验用的源地址（错误文案与市场名推导用） */
function indexUrlOfMarketplaceSource(source: MarketplaceSource): string {
  if (source.kind === 'url') {
    return source.url;
  }
  if (source.kind === 'github') {
    return `https://github.com/${source.repo}`;
  }
  if (source.kind === 'git') {
    return source.url;
  }
  return path.resolve(source.path);
}

/**
 * 就地把官方 dsh 市场 index 转换为内核 marketplace.json；非 index 内容返回 false。
 * 转换失败（index 非法）抛 MarketIndexError，添加阶段即可见。
 */
function convertMarketIndexFileInPlace(manifestPath: string, indexUrl: string): boolean {
  const raw = readJsonFile<unknown>(manifestPath);
  if (raw === null || !isMarketIndexValue(raw)) {
    return false;
  }
  writeJsonAtomic(manifestPath, indexToMarketplaceManifestData(parseMarketIndex(raw), indexUrl));
  return true;
}

/** 仓库根（或 index path 子目录）内的 index.json 路径；不存在返回 null */
function resolveGitMarketIndexPathSync(source: Extract<MarketplaceSource, { kind: 'git' }>, repoDir: string): string | null {
  const relative = source.path ?? 'index.json';
  const candidate = path.resolve(repoDir, relative);
  if (!isPathInsideRepository(repoDir, candidate)) {
    return null;
  }
  if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
    return null;
  }
  return candidate;
}

/** 子路径必须落在仓库根内（防 index path 越界） */
function isPathInsideRepository(repoDir: string, candidate: string): boolean {
  const rel = path.relative(path.resolve(repoDir), path.resolve(candidate));
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** 把市场源物化为可读清单（远程源落临时目录；失败时清理临时产物） */
export async function materializeMarketplaceSourceToTemp(source: MarketplaceSource): Promise<MaterializedMarketplaceSource> {
  if (source.kind === 'directory' || source.kind === 'file') {
    const installLocation = path.resolve(source.path);
    const manifestPath = resolveMarketplaceManifestPathSync(installLocation);
    if (!manifestPath) {
      throw new Error(`Marketplace manifest not found under: ${installLocation}`);
    }
    return { manifestPath, installLocation, isTemp: false, cleanup: () => undefined };
  }

  const tempRoot = makeTempDir('yuna-marketplace');
  try {
    if (source.kind === 'url') {
      const manifestPath = path.join(tempRoot, 'marketplace.json');
      await downloadFile(source.url, manifestPath);
      // info 官方 dsh 市场 index：下载内容若为 format:1 index 则就地转换为 marketplace.json
      convertMarketIndexFileInPlace(manifestPath, source.url);
      return { manifestPath, installLocation: manifestPath, isTemp: true, cleanup: () => fs.rmSync(tempRoot, { recursive: true, force: true }) };
    }

    const repoDir = path.join(tempRoot, 'repo');
    await cloneRepo(source, repoDir);
    let manifestPath = resolveMarketplaceManifestPathSync(repoDir);
    if (!manifestPath && source.kind === 'git') {
      // info 官方 dsh git index 仓库：仓库内 index.json 兼容为市场清单
      const indexPath = resolveGitMarketIndexPathSync(source, repoDir);
      if (indexPath && convertMarketIndexFileInPlace(indexPath, indexUrlOfMarketplaceSource(source))) {
        manifestPath = resolveMarketplaceManifestPathSync(repoDir);
      }
    }
    if (!manifestPath) {
      throw new Error('Marketplace manifest not found in cloned repository.');
    }
    return { manifestPath, installLocation: repoDir, isTemp: true, cleanup: () => fs.rmSync(tempRoot, { recursive: true, force: true }) };
  } catch (error) {
    fs.rmSync(tempRoot, { recursive: true, force: true });
    throw error;
  }
}

/** 市场源展示标签（面板 sourceLabel） */
export function sourceLabelOfMarketplace(source: MarketplaceSource): string {
  switch (source.kind) {
    case 'github':
      return source.ref ? `${source.repo}#${source.ref}` : source.repo;
    case 'git':
      return source.ref ? `${source.url}#${source.ref}` : source.url;
    case 'url':
      return source.url;
    case 'directory':
    case 'file':
      return source.path;
  }
}
