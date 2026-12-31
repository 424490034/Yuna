/**
 * Windows 发版命令纯逻辑：
 * 版本号计算、参数解析、发布产物命名、git remote 选择与 GitHub Release 资产同步策略。
 */
import { gunzipSync } from 'node:zlib';

/** 支持的版本升级档位 */
export type ReleaseBump = 'patch' | 'minor' | 'major';

/** 发版命令解析后的选项 */
export interface ReleaseWinOptions {
  /** 显式指定的新版本号，缺省由升级档位计算 */
  version: string | null;
  /** 版本升级档位，默认 patch */
  bump: ReleaseBump;
  /** 是否覆盖 release 上的同名资产 */
  overwrite: boolean;
  /** 是否续跑当前提交上已存在的版本 tag */
  resume: boolean;
  /** 是否跳过 exe 打包，复用 release/build 产物 */
  skipBuild: boolean;
  /** 是否跳过增值模块构建与上传 */
  skipRust: boolean;
  /** 推送 tag 的 git remote 名称，缺省自动选择 GitHub 远端 */
  remote: string | null;
  /** 是否仅显示帮助 */
  help: boolean;
}

/** GitHub 仓库坐标 */
export interface GitHubRepository {
  /** 仓库所有者 */
  owner: string;
  /** 仓库名 */
  repo: string;
}

/** GitHub Release 资产最小字段 */
export interface GitHubReleaseAsset {
  /** 资产数字 ID */
  id: number;
  /** 资产文件名 */
  name: string;
}

/** GitHub Release 最小字段 */
export interface GitHubReleaseInfo {
  /** Release 数字 ID */
  id: number;
  /** Release 页面地址 */
  htmlUrl: string;
  /** Release 页面正文（发版文档） */
  body: string;
  /** 已有资产列表 */
  assets: GitHubReleaseAsset[];
}

/** 待上传的本地发布产物 */
export interface ReleaseFile {
  /** 上传到 release 的文件名 */
  name: string;
  /** 本地文件绝对路径 */
  path: string;
}

/** 发版文档中的单条提交摘要 */
export interface ReleaseCommit {
  /** 提交完整 SHA */
  sha: string;
  /** 提交标题 */
  subject: string;
}

/** GitHub release 资产同步能力（由真实 API 客户端实现，测试可注入替身） */
export interface ReleaseApi {
  /** 按 tag 查询 release，不存在返回 null */
  getReleaseByTag(tag: string): Promise<GitHubReleaseInfo | null>;
  /** 创建 release */
  createRelease(input: {
    tag: string;
    targetCommitish: string;
    body: string;
  }): Promise<GitHubReleaseInfo>;
  /** 更新已有 release 的发版文档 */
  updateRelease(input: { releaseId: number; body: string }): Promise<GitHubReleaseInfo>;
  /** 删除单个资产 */
  deleteAsset(assetId: number): Promise<void>;
  /** 上传单个资产 */
  uploadAsset(input: { releaseId: number; name: string; path: string }): Promise<GitHubReleaseAsset>;
}

/** 资产同步输入 */
export interface SyncReleaseAssetsInput {
  /** GitHub release 操作客户端 */
  api: ReleaseApi;
  /** 目标 release tag，例如 v0.0.6 */
  tag: string;
  /** 新建 release 时使用的提交 */
  targetCommitish: string;
  /** 写入 release 页面正文的发版文档 */
  body: string;
  /** 待上传产物，按数组顺序上传 */
  files: ReleaseFile[];
  /** 是否覆盖同名资产 */
  overwrite: boolean;
  /** 进度日志输出，缺省静默 */
  log?: (message: string) => void;
}

/** 资产同步结果 */
export interface ReleaseSyncResult {
  /** 最终 release 信息 */
  release: GitHubReleaseInfo;
  /** 是否由本次调用新建 */
  created: boolean;
  /** 本次成功上传的资产名 */
  uploaded: string[];
  /** 本次覆盖删除的资产名 */
  removed: string[];
}

/** 资产同步计划 */
export interface ReleaseAssetPlan {
  /** 需要先删除的同名资产 ID */
  deleteIds: number[];
  /** 需要上传的资产名 */
  uploadNames: string[];
}

/** git remote -v 的解析结果 */
export interface GitRemoteListing {
  /** remote 名称 */
  name: string;
  /** fetch 地址列表 */
  fetchUrls: string[];
  /** push 地址列表 */
  pushUrls: string[];
}

/** 版本号匹配：仅接受 主.次.修订，可带 v 前缀 */
const VERSION_PATTERN = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** 合法升级档位集合 */
const RELEASE_BUMPS: readonly ReleaseBump[] = ['patch', 'minor', 'major'];

/** 解析版本号；非法格式抛出异常 */
export function parseVersion(value: string): { major: number; minor: number; patch: number } {
  const matched = VERSION_PATTERN.exec(value.trim());
  if (!matched) {
    throw new Error(`版本号格式非法：${value}（示例：0.0.6）`);
  }
  return {
    major: Number(matched[1]),
    minor: Number(matched[2]),
    patch: Number(matched[3]),
  };
}

/** 归一化版本号（去掉可选 v 前缀） */
export function normalizeVersion(value: string): string {
  const parsed = parseVersion(value);
  return `${parsed.major}.${parsed.minor}.${parsed.patch}`;
}

/** 比较两个版本号：左小于右返回 -1，相等返回 0，左大于右返回 1 */
export function compareVersions(left: string, right: string): number {
  const leftParsed = parseVersion(left);
  const rightParsed = parseVersion(right);
  if (leftParsed.major !== rightParsed.major) {
    return leftParsed.major < rightParsed.major ? -1 : 1;
  }
  if (leftParsed.minor !== rightParsed.minor) {
    return leftParsed.minor < rightParsed.minor ? -1 : 1;
  }
  if (leftParsed.patch !== rightParsed.patch) {
    return leftParsed.patch < rightParsed.patch ? -1 : 1;
  }
  return 0;
}

/** 按档位递增版本号 */
export function bumpVersion(current: string, bump: ReleaseBump): string {
  const parsed = parseVersion(current);
  if (bump === 'major') {
    return `${parsed.major + 1}.0.0`;
  }
  if (bump === 'minor') {
    return `${parsed.major}.${parsed.minor + 1}.0`;
  }
  return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}`;
}

/** 计算本次发布版本：显式版本必须高于当前版本 */
export function resolveNextVersion(
  current: string,
  input: { version?: string | null; bump?: ReleaseBump },
): string {
  const currentVersion = normalizeVersion(current);
  if (input.version != null) {
    const nextVersion = normalizeVersion(input.version);
    if (compareVersions(nextVersion, currentVersion) <= 0) {
      throw new Error(`指定的版本 ${nextVersion} 必须高于当前版本 ${currentVersion}`);
    }
    return nextVersion;
  }
  return bumpVersion(currentVersion, input.bump ?? 'patch');
}

/** 版本号对应的 release tag */
export function releaseTagForVersion(version: string): string {
  return `v${normalizeVersion(version)}`;
}

/** 判断字符串是否为合法升级档位 */
function isReleaseBump(value: string): value is ReleaseBump {
  return (RELEASE_BUMPS as readonly string[]).includes(value);
}

/** 读取需要参数值的选项；缺失或后接选项时直接报错 */
function readOptionValue(argv: readonly string[], index: number, flag: string): string {
  const value = argv[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error(`${flag} 缺少参数值`);
  }
  return value;
}

/** 解析发版命令行参数；未知参数、冲突组合与非法升级档位直接报错 */
export function parseReleaseArgs(argv: readonly string[]): ReleaseWinOptions {
  const options: ReleaseWinOptions = {
    version: null,
    bump: 'patch',
    overwrite: false,
    resume: false,
    skipBuild: false,
    skipRust: false,
    remote: null,
    help: false,
  };
  let bumpSpecified = false;

  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    switch (item) {
      case '--help':
      case '-h':
        options.help = true;
        break;
      case '--overwrite':
        options.overwrite = true;
        break;
      case '--resume':
        options.resume = true;
        break;
      case '--skip-build':
        options.skipBuild = true;
        break;
      case '--skip-rust':
        options.skipRust = true;
        break;
      case '--version':
        options.version = readOptionValue(argv, index, '--version');
        index += 1;
        break;
      case '--bump': {
        const value = readOptionValue(argv, index, '--bump');
        if (!isReleaseBump(value)) {
          throw new Error(`--bump 只支持 patch、minor、major，收到：${value}`);
        }
        options.bump = value;
        bumpSpecified = true;
        index += 1;
        break;
      }
      case '--remote':
        options.remote = readOptionValue(argv, index, '--remote');
        index += 1;
        break;
      default:
        throw new Error(`未知参数：${item}（查看帮助：pnpm run release:win -- --help）`);
    }
  }

  if (options.version !== null && bumpSpecified) {
    throw new Error('--version 与 --bump 不能同时使用');
  }
  if (options.resume && options.version !== null) {
    throw new Error('--resume 与 --version 不能同时使用');
  }
  if (options.resume && bumpSpecified) {
    throw new Error('--resume 与 --bump 不能同时使用');
  }
  if (options.skipBuild && !options.resume) {
    throw new Error('--skip-build 只能与 --resume 一起使用');
  }
  return options;
}

/** 替换 package.json 中首个顶层 version 字段，保留其余文本原样 */
export function replacePackageVersion(raw: string, nextVersion: string): string {
  const version = normalizeVersion(nextVersion);
  const pattern = /^(\s*"version"\s*:\s*")[^"]+(")/m;
  if (!pattern.test(raw)) {
    throw new Error('package.json 中未找到顶层 version 字段');
  }
  return raw.replace(pattern, (_match: string, prefix: string, suffix: string) => {
    return `${prefix}${version}${suffix}`;
  });
}

/** 计算本次发布必须上传的资产名，顺序固定：安装包 → 更新元数据 → 增量块 */
export function expectedReleaseAssetNames(input: { productName: string; version: string }): string[] {
  const installer = `${input.productName}_Setup_${input.version}.exe`;
  return [installer, 'latest.yml', `${installer}.blockmap`];
}

/** latest.yml 中安装包条目的最小字段 */
export interface LatestYmlInstallerInfo {
  /** 安装包文件名 */
  installerName: string;
  /** 安装包字节数 */
  size: number;
  /** 安装包 sha512 Base64 摘要 */
  sha512: string;
}

/** 从 latest.yml 原文解析安装包条目（文件名、大小、sha512）；缺失字段时抛出可读错误 */
export function parseLatestYmlInstallerInfo(raw: string): LatestYmlInstallerInfo {
  const urlMatched = /^\s*-\s+url:\s*(\S+)\s*$/m.exec(raw);
  if (!urlMatched) {
    throw new Error('latest.yml 解析失败：未找到 files 安装包条目');
  }
  const sizeMatched = /^\s*size:\s*(\d+)\s*$/m.exec(raw);
  if (!sizeMatched) {
    throw new Error('latest.yml 解析失败：未找到安装包大小 size');
  }
  const shaMatched = /sha512:\s*([A-Za-z0-9+/=]+)/.exec(raw);
  if (!shaMatched) {
    throw new Error('latest.yml 解析失败：未找到 sha512 校验和');
  }
  return {
    installerName: urlMatched[1],
    size: Number(sizeMatched[1]),
    sha512: shaMatched[1],
  };
}

/**
 * 解出 blockmap 的 JSON 文本
 * info electron-builder 26 起 .blockmap 改为 gzip 压缩；旧版产物仍是明文 JSON，两种都兼容
 * @param raw blockmap 原文（字符串或字节）
 * @returns JSON 文本
 */
export function decodeBlockmapRaw(raw: string | Uint8Array): string {
  if (typeof raw === 'string') {
    return raw;
  }
  const buffer = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
  if (buffer.length >= 2 && buffer[0] === 0x1f && buffer[1] === 0x8b) {
    try {
      return gunzipSync(buffer).toString('utf8');
    } catch {
      throw new Error('blockmap 解析失败：gzip 解压失败');
    }
  }
  return buffer.toString('utf8');
}

/** 从 blockmap 原文解析全部块大小之和（即安装包字节数）；结构非法时抛出可读错误 */
export function parseBlockmapInstallerSize(raw: string | Uint8Array): number {
  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeBlockmapRaw(raw)) as unknown;
  } catch {
    throw new Error('blockmap 解析失败：不是合法 JSON');
  }
  const record =
    typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
  const files = record && Array.isArray(record.files) ? record.files : null;
  const entry =
    files && files.length > 0 && typeof files[0] === 'object' && files[0] !== null
      ? (files[0] as Record<string, unknown>)
      : null;
  const sizes = entry && Array.isArray(entry.sizes) ? entry.sizes : null;
  if (!sizes || sizes.length === 0) {
    throw new Error('blockmap 解析失败：未找到 files[0].sizes 块大小列表');
  }
  let total = 0;
  for (const size of sizes) {
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) {
      throw new Error('blockmap 解析失败：sizes 存在非法块大小');
    }
    total += size;
  }
  return total;
}

/** 校验 exe / latest.yml / blockmap 三者来自同一次构建；任一对不上即抛错阻断发版 */
export function verifyReleaseArtifactCoherence(input: {
  installerName: string;
  installerSize: number;
  installerSha512: string;
  latestYmlRaw: string;
  blockmapRaw: string | Uint8Array;
}): void {
  const ymlInfo = parseLatestYmlInstallerInfo(input.latestYmlRaw);
  if (ymlInfo.installerName !== input.installerName) {
    throw new Error(
      `发版产物校验失败：latest.yml 指向 ${ymlInfo.installerName}，与待上传安装包 ${input.installerName} 不一致，产物可能来自不同构建`,
    );
  }
  if (ymlInfo.size !== input.installerSize) {
    throw new Error(
      `发版产物校验失败：latest.yml 声明大小 ${ymlInfo.size} 与安装包实际大小 ${input.installerSize} 不一致，latest.yml 可能来自旧构建`,
    );
  }
  if (ymlInfo.sha512 !== input.installerSha512) {
    throw new Error(
      '发版产物校验失败：latest.yml sha512 与安装包实际校验和不一致，latest.yml 与 exe 来自不同构建；请重新完整打包后重试，禁止只重传部分资产',
    );
  }
  const blockmapSize = parseBlockmapInstallerSize(input.blockmapRaw);
  if (blockmapSize !== input.installerSize) {
    throw new Error(
      `发版产物校验失败：blockmap 描述大小 ${blockmapSize} 与安装包实际大小 ${input.installerSize} 不一致，blockmap 可能来自旧构建`,
    );
  }
}

/** 解析 GitHub 仓库地址为 owner/repo；仅接受 github.com 地址 */
export function parseGitHubRepository(repository: unknown): GitHubRepository {
  let url: string | null = null;
  if (typeof repository === 'string') {
    url = repository;
  } else if (typeof repository === 'object' && repository !== null) {
    const record = repository as Record<string, unknown>;
    if (typeof record.url === 'string') {
      url = record.url;
    }
  }
  if (url === null || url.trim().length === 0) {
    throw new Error('package.json 缺少 repository 地址');
  }
  const matched = /github\.com[/:]([^/\s]+)\/([^/\s#]+?)(?:\.git)?\/?$/i.exec(url.trim());
  if (!matched) {
    throw new Error(`repository 不是 GitHub 仓库地址：${url}`);
  }
  return { owner: matched[1], repo: matched[2] };
}

/** 解析 git remote -v 输出 */
export function parseGitRemoteVerbose(output: string): GitRemoteListing[] {
  const remotes = new Map<string, GitRemoteListing>();
  for (const line of output.split(/\r?\n/)) {
    const matched = /^(\S+)\s+(\S+)\s+\((fetch|push)\)\s*$/.exec(line.trim());
    if (!matched) {
      continue;
    }
    const [, name, url, direction] = matched;
    let remote = remotes.get(name);
    if (!remote) {
      remote = { name, fetchUrls: [], pushUrls: [] };
      remotes.set(name, remote);
    }
    if (direction === 'fetch') {
      remote.fetchUrls.push(url);
    } else {
      remote.pushUrls.push(url);
    }
  }
  return [...remotes.values()];
}

/** 判断 remote 的所有 push 地址是否都指向指定 GitHub 仓库 */
function remotePushesToRepository(remote: GitRemoteListing, repository: GitHubRepository): boolean {
  if (remote.pushUrls.length === 0) {
    return false;
  }
  return remote.pushUrls.every((url) => {
    try {
      const parsed = parseGitHubRepository(url);
      return (
        parsed.owner.toLowerCase() === repository.owner.toLowerCase() &&
        parsed.repo.toLowerCase() === repository.repo.toLowerCase()
      );
    } catch {
      return false;
    }
  });
}

/** 选择用于推送 tag 的 git remote：优先 github，其次 origin，否则首个匹配项 */
export function chooseGitHubRemote(input: {
  remotes: GitRemoteListing[];
  repository: GitHubRepository;
  hint?: string | null;
}): string {
  if (input.hint) {
    if (!input.remotes.some((remote) => remote.name === input.hint)) {
      throw new Error(`未找到 git remote：${input.hint}`);
    }
    return input.hint;
  }
  const candidates = input.remotes.filter((remote) =>
    remotePushesToRepository(remote, input.repository),
  );
  if (candidates.length === 0) {
    throw new Error('未找到指向该 GitHub 仓库的推送远端，请用 --remote 指定');
  }
  const preferred =
    candidates.find((remote) => remote.name === 'github') ??
    candidates.find((remote) => remote.name === 'origin') ??
    candidates[0];
  return preferred.name;
}

/** 校验 GitHub token；优先 GH_TOKEN，其次 GITHUB_TOKEN */
export function resolveGitHubToken(env: Record<string, string | undefined>): string {
  const token = (env.GH_TOKEN ?? env.GITHUB_TOKEN ?? '').trim();
  if (!token) {
    throw new Error('缺少 GitHub 访问令牌：请设置环境变量 GH_TOKEN 或 GITHUB_TOKEN');
  }
  return token;
}

/** 规划资产同步：同名资产默认拒绝，只有显式覆盖才删除并重传 */
export function planReleaseAssetSync(input: {
  expectedNames: string[];
  existingAssets: GitHubReleaseAsset[];
  overwrite: boolean;
}): ReleaseAssetPlan {
  const expected = new Set(input.expectedNames);
  const conflicts = input.existingAssets.filter((asset) => expected.has(asset.name));
  if (conflicts.length > 0 && !input.overwrite) {
    throw new Error(
      `GitHub release 已存在同名资产：${conflicts.map((asset) => asset.name).join('、')}；如需覆盖，请追加 --overwrite`,
    );
  }
  return {
    deleteIds: input.overwrite ? conflicts.map((asset) => asset.id) : [],
    uploadNames: [...input.expectedNames],
  };
}

/**
 * 同步一个 release 的发布资产。
 * release 不存在时先创建；随后按计划删除冲突资产（仅覆盖模式）并上传全部产物。
 */
export async function syncReleaseAssets(
  input: SyncReleaseAssetsInput,
): Promise<ReleaseSyncResult> {
  const log = input.log ?? (() => undefined);
  const existing = await input.api.getReleaseByTag(input.tag);
  let release: GitHubReleaseInfo;
  let created = false;

  if (existing === null) {
    log(`创建 GitHub release ${input.tag}`);
    release = await input.api.createRelease({
      tag: input.tag,
      targetCommitish: input.targetCommitish,
      body: input.body,
    });
    created = true;
  } else {
    log(`复用已有 GitHub release ${input.tag}`);
    release = existing;
  }

  const plan = planReleaseAssetSync({
    expectedNames: input.files.map((file) => file.name),
    existingAssets: release.assets,
    overwrite: input.overwrite,
  });

  if (!created && release.body !== input.body) {
    log(`更新 GitHub release ${input.tag} 的发版文档`);
    release = await input.api.updateRelease({
      releaseId: release.id,
      body: input.body,
    });
  }

  const removed: string[] = [];
  const uploadedAssets: GitHubReleaseAsset[] = [];
  for (const assetId of plan.deleteIds) {
    const asset = release.assets.find((item) => item.id === assetId);
    log(`删除同名资产 ${asset?.name ?? String(assetId)}`);
    await input.api.deleteAsset(assetId);
    if (asset) {
      removed.push(asset.name);
    }
  }

  const uploaded: string[] = [];
  for (const file of input.files) {
    if (!plan.uploadNames.includes(file.name)) {
      continue;
    }
    log(`上传资产 ${file.name}`);
    const uploadedAsset = await input.api.uploadAsset({
      releaseId: release.id,
      name: file.name,
      path: file.path,
    });
    uploadedAssets.push(uploadedAsset);
    uploaded.push(file.name);
  }

  const retainedAssets = release.assets.filter(
    (asset) => !plan.deleteIds.includes(asset.id),
  );
  return {
    release: { ...release, assets: [...retainedAssets, ...uploadedAssets] },
    created,
    uploaded,
    removed,
  };
}

/** 发版文档默认分组顺序 */
const RELEASE_NOTE_GROUP_ORDER = [
  '新增功能',
  '问题修复',
  '性能优化',
  '重构优化',
  '界面与样式',
  '文档',
  '其他改动',
] as const;

/** 解析 git log 的 %H%x1f%s%x1e 输出为提交摘要列表 */
export function parseReleaseCommitLog(output: string): ReleaseCommit[] {
  const commits: ReleaseCommit[] = [];
  for (const rawRecord of output.split('\x1e')) {
    const record = rawRecord.replace(/^[\r\n]+/, '');
    if (record.trim().length === 0) {
      continue;
    }
    const separator = record.indexOf('\x1f');
    if (separator < 0) {
      throw new Error(`git log 输出格式非法：缺少字段分隔符（${record.slice(0, 40)}）`);
    }
    const sha = record.slice(0, separator).trim();
    const subject = record.slice(separator + 1).trim();
    if (sha.length === 0) {
      throw new Error('git log 输出格式非法：缺少提交 SHA');
    }
    commits.push({ sha, subject });
  }
  return commits;
}

/** 从已有 tag 中选出低于当前发布版本的最高版本 tag 作为上一版本 */
export function selectPreviousReleaseTag(
  tags: readonly string[],
  version: string,
): string | null {
  const nextVersion = normalizeVersion(version);
  let previous: string | null = null;
  for (const rawTag of tags) {
    const tag = rawTag.trim();
    if (!tag.startsWith('v')) {
      continue;
    }
    let candidate: string;
    try {
      candidate = normalizeVersion(tag);
    } catch {
      continue;
    }
    if (compareVersions(candidate, nextVersion) >= 0) {
      continue;
    }
    if (previous === null || compareVersions(candidate, previous) > 0) {
      previous = tag;
    }
  }
  return previous;
}

/** 根据提交标题的 conventional 类型归入发版文档分组 */
function releaseNoteGroup(subject: string): string {
  const matched = /^([a-zA-Z]+)(?:\([^)]*\))?!?:/.exec(subject.trim());
  const type = matched ? matched[1].toLowerCase() : '';
  switch (type) {
    case 'feat':
      return '新增功能';
    case 'fix':
      return '问题修复';
    case 'perf':
      return '性能优化';
    case 'refactor':
      return '重构优化';
    case 'style':
      return '界面与样式';
    case 'docs':
      return '文档';
    default:
      return '其他改动';
  }
}

/**
 * 发版文档脱敏：把提交标题中的其他仓库/内部引擎名称改写为中性业务表述。
 * 只处理展示文本，不修改 git 历史或提交记录。
 */
export function sanitizeReleaseNoteSubject(subject: string): string {
  return subject
    .replace(/\bdsh-whale-eye\b/gi, 'whale-eye')
    .replace(/\bDSH skill\b/g, '智能体技能')
    .replace(/\bdsh\b/g, 'runtime')
    .replace(/\bDSH\b/g, '智能体运行时')
    .replace(/\bdeepseek[-\s]+harness\b/gi, '智能体运行时')
    .replace(/\byuan-platform\b/gi, 'IDE')
    .replace(/\bOh My Pi\b/gi, '内核')
    .replace(/\bOMP\b/g, '内核');
}

/** 生成写入 GitHub Release 正文的完整发版文档 */
export function buildReleaseNotes(input: {
  tag: string;
  previousTag: string | null;
  repository: GitHubRepository;
  commits: readonly ReleaseCommit[];
}): string {
  const lines: string[] = ['## 更新内容', ''];
  if (input.previousTag) {
    lines.push(
      `本版本 **${input.tag}** 汇总了自上一版本 **${input.previousTag}** 以来的全部改动，共 ${input.commits.length} 项：`,
      '',
    );
  } else {
    lines.push(
      `本版本 **${input.tag}** 未找到上一版本 tag，以下为本次发布的全部改动，共 ${input.commits.length} 项：`,
      '',
    );
  }

  if (input.commits.length === 0) {
    lines.push('- 本次发布仅包含版本更新，无其他改动。', '');
  } else {
    for (const title of RELEASE_NOTE_GROUP_ORDER) {
      const commits = input.commits.filter(
        (commit) => releaseNoteGroup(commit.subject) === title,
      );
      if (commits.length === 0) {
        continue;
      }
      lines.push(`### ${title}`, '');
      for (const commit of commits) {
        lines.push(`- ${sanitizeReleaseNoteSubject(commit.subject)}（${commit.sha.slice(0, 9)}）`);
      }
      lines.push('');
    }
  }

  const repoPath = `${encodeURIComponent(input.repository.owner)}/${encodeURIComponent(input.repository.repo)}`;
  const tagPath = encodeURIComponent(input.tag);
  lines.push('### 变更对比', '');
  if (input.previousTag) {
    const previousPath = encodeURIComponent(input.previousTag);
    lines.push(`https://github.com/${repoPath}/compare/${previousPath}...${tagPath}`, '');
  } else {
    lines.push(`https://github.com/${repoPath}/releases/tag/${tagPath}`, '');
  }
  return lines.join('\n');
}
