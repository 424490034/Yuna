/**
 * workspaceContextCore — @工作区文件引用展开纯核心（洋葱圈 Core 层）
 * 参考 Yuna workspaceContextExpand：
 * 渲染层 file chip 发送 wire 文本 `@相对路径`，主进程扫描最后一条用户消息，
 * 命中工作区真实文件时把文件内容注入到消息前部（仅影响发往模型的副本，不改落库内容）
 */

import fs from 'node:fs';
import path from 'node:path';
import { createGitignoreCascade, fsGitignoreIo } from '../../../gitignoreCascadeCore';
import { stripPasteRefTokens } from './attachmentRefTextCore';
import { FsScanCache, runCachedScanAsync, type FsWalkOptions } from './fsScanCacheCore';
import { walkWorkspace, type WalkIo } from './workspaceWalkCore';

/** 统计文本行数（统一换行口径：CRLF / CR / LF 均视为换行） */
function countLinesOf(text: string): number {
  return text.split(/\r\n|\r|\n/).length;
}

/** 内联图片上限（2MB）与扩展名白名单 */
const INLINE_IMAGE_MAX_BYTES = 2_000_000;
const INLINE_IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']);

/** @ 引用注入的单文件内容上限（防止大文件撑爆上下文） */
const MAX_FILE_CONTENT_CHARS = 60_000;

/** 路径前缀 Trie 节点（子供表 + 终端标记） */
interface PathPrefixTrieNode {
  children: Map<string, PathPrefixTrieNode>;
  terminal: boolean;
}

/**
 * 构建路径前缀 Trie（正斜杠归一化路径集）。
 * 用于把 @ 引用的「最长前缀命中」从 O(路径数) 线性扫描降为 O(待匹配文本长度)。
 */
function buildPathPrefixTrie(paths: Iterable<string>): PathPrefixTrieNode {
  const root: PathPrefixTrieNode = { children: new Map(), terminal: false };
  for (const p of paths) {
    if (!p) {
      continue;
    }
    let node = root;
    for (const ch of p) {
      let child = node.children.get(ch);
      if (!child) {
        child = { children: new Map(), terminal: false };
        node.children.set(ch, child);
      }
      node = child;
    }
    node.terminal = true;
  }
  return root;
}

/**
 * 自 start 起在 Trie 中取「最长命中前缀」的长度（沿 Trie 下钻，记录最深的终端位置）。
 * 与既有 paths.find（按长度降序取首个前缀命中）语义一致：命中最长已知路径；无命中返回 0。
 */
function matchLongestPathPrefixAt(
  text: string,
  start: number,
  root: PathPrefixTrieNode,
): number {
  let node = root;
  let best = 0;
  for (let j = start; j < text.length; j += 1) {
    const child = node.children.get(text[j]);
    if (!child) {
      break;
    }
    node = child;
    if (node.terminal) {
      best = j - start + 1;
    }
  }
  return best;
}

/**
 * 用已知相对路径集合对文本做 @ 前缀匹配（最长路径优先，验证真实存在性）。
 * 实现改用前缀 Trie：一次构建后每个 @ 位 O(命中长度) 完成，替代原先的排序 + 逐 @ 线性扫描。
 * @returns 按出现顺序的去重路径列表
 */
export function collectAtWorkspacePathsInText(
  text: string,
  knownRelativePaths: string[],
): string[] {
  const paths = [...new Set(knownRelativePaths.map((p) => p.replace(/\\/g, '/')))];
  const trie = buildPathPrefixTrie(paths);
  const seen = new Set<string>();
  const order: string[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '@' || ch === '\uFF03') {
      const matchedLength = matchLongestPathPrefixAt(text, i + 1, trie);
      if (matchedLength > 0) {
        const hit = text.slice(i + 1, i + 1 + matchedLength);
        if (!seen.has(hit)) {
          seen.add(hit);
          order.push(hit);
        }
        i += 1 + matchedLength;
        continue;
      }
    }
    i += 1;
  }
  return order;
}

/** 按扩展名推断内联图片 MIME */
function mimeForInlineImage(ext: string): string {
  switch (ext) {
    case 'png':
      return 'image/png';
    case 'gif':
      return 'image/gif';
    case 'webp':
      return 'image/webp';
    case 'jpg':
    case 'jpeg':
    default:
      return 'image/jpeg';
  }
}

/**
 * 从文件相对路径列表推导目录前缀集合（`a/b/c.ts` → `a`、`a/b`），
 * 供 @ 目录引用匹配（knownFiles 仅含文件，目录需单独参与匹配）
 */
export function collectDirPrefixesFromFiles(files: readonly string[]): string[] {
  const set = new Set<string>();
  for (const f of files) {
    const norm = f.replace(/\\/g, '/');
    let idx = norm.indexOf('/');
    while (idx > 0) {
      set.add(norm.slice(0, idx));
      idx = norm.indexOf('/', idx + 1);
    }
  }
  return [...set];
}

/**
 * 展开单条用户文本中的 @ 引用为文件内容块（图片转 base64 内联，二进制仅报元信息；
 * 目录引用仅注入路径提示块，不展开内容——目录上下文按轻量语义告知模型路径与文件数）
 * @param knownFiles 可选的工作区文件相对路径列表（同轮已枚举时传入复用，避免重复全量扫描；缺省时自枚举）
 * @returns 展开后的文本（无命中时原样返回）
 */
export async function expandUserTextWithWorkspaceFiles(
  text: string,
  workspaceRoot: string,
  knownFiles?: string[],
): Promise<string> {
  let known: string[];
  try {
    if (knownFiles) {
      // info 同轮复用调用方已枚举的文件列表（毫秒窗口内文件系统不变，结果等价）
      known = knownFiles;
    } else {
      // info 全量枚举：@ 引用需精确验证路径存在，配额截断会让根级/后字母序路径（如 package.json）展开失败
      known = await listWorkspaceRelativeFiles(workspaceRoot, Infinity);
    }
  } catch {
    return text;
  }
  // info 目录前缀集合参与匹配：文件引用优先（同前缀时文件路径更长先命中），目录仅注入提示
  const matchable = [...known, ...collectDirPrefixesFromFiles(known)];
  const refs = collectAtWorkspacePathsInText(text, matchable);
  if (refs.length === 0) {
    return text;
  }
  const knownSet = new Set(known);
  const blocks: string[] = [];
  for (const rel of refs) {
    // info 目录引用：注入提示块（文件数从 knownFiles 前缀计数；不读取任何目录内容）
    if (!knownSet.has(rel)) {
      const prefix = `${rel}/`;
      const fileCount = known.filter((f) => f === rel || f.startsWith(prefix)).length;
      blocks.push(`### 工作区目录: ${rel}\n（目录引用，包含 ${fileCount} 个文件；如需文件内容请用工具读取。）\n`);
      continue;
    }
    try {
      const full = path.resolve(workspaceRoot, rel);
      const rootAbs = path.resolve(workspaceRoot);
      if (full !== rootAbs && !full.startsWith(rootAbs + path.sep)) {
        continue;
      }
      const stat = await fs.promises.stat(full);
      if (!stat.isFile()) {
        continue;
      }
      const buf = await fs.promises.readFile(full);
      const ext = path.extname(rel).slice(1).toLowerCase();
      if (INLINE_IMAGE_EXTS.has(ext) && buf.length > 0 && buf.length <= INLINE_IMAGE_MAX_BYTES) {
        const mime = mimeForInlineImage(ext);
        const b64 = buf.toString('base64');
        const base = path.basename(rel);
        blocks.push(`### Attached image: ${rel}\n![${base}](data:${mime};base64,${b64})\n`);
        continue;
      }
      if (!buf.includes(0)) {
        let content = buf.toString('utf8');
        if (content.length > MAX_FILE_CONTENT_CHARS) {
          content = `${content.slice(0, MAX_FILE_CONTENT_CHARS)}\n... (truncated, total ${content.length} chars)`;
        }
        blocks.push(`### 工作区文件: ${rel}\n\`\`\`\n${content}\n\`\`\`\n`);
      } else {
        blocks.push(
          `### 工作区文件: ${rel}\n（二进制文件，${buf.length} 字节 — 已引用路径，可通过工具读取。）\n`,
        );
      }
    } catch {
      blocks.push(`### 工作区文件: ${rel}\n（读取失败）\n`);
    }
  }
  if (blocks.length === 0) {
    return text;
  }
  return `${blocks.join('\n')}\n---\n\n${text}`;
}

/** 结构化引用目录枚举跳过的噪音目录（与工作区枚举默认忽略集保持一致） */
const STRUCTURED_SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'out',
  'build',
  '.next',
  '.turbo',
  'coverage',
  '.cache',
]);

/** 结构化工作区根描述（主项目 + 参考项目；纯数据便于单测注入） */
export interface StructuredWorkspaceFolder {
  /** 稳定键：主项目为 'main'，参考项目为规范化绝对路径键 */
  rootKey: string;
  /** 根绝对路径 */
  absPath: string;
  /** 根类型 */
  kind: 'main' | 'reference';
}

/** 路径归一化键：统一斜杠 + 去尾分隔符 + 转小写（渲染层 rootKey 采用同一归一化规则） */
export function normalizeStructuredRootKey(p: string): string {
  return p.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

/** 判定绝对路径是否位于根内（含相等；path.relative 规避盘符/前缀误报） */
function isInsideStructuredRoot(rootAbs: string, abs: string): boolean {
  const norm = (p: string): string =>
    process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p);
  const rel = path.relative(norm(rootAbs), norm(abs));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** 结构化引用解析目标：根绝对路径与根类型（决定 label 形式） */
interface StructuredRefTarget {
  rootAbs: string;
  kind: 'main' | 'reference';
}

/**
 * 解析 part 的 rootKey 到候选工作区根（按尝试顺序返回）：
 * - 缺省 / 'main'：主根优先，其后依次为参考根 —— 即跨根兜底，
 *   手输或无 rootKey 的相对路径在主根未命中时按参考根回退查找；
 * - 显式参考根键或主根绝对路径键：仅返回该单一根
 *   （显式 rootKey 代表明确意图，不回退到其他根，避免张冠李戴）；
 * - 无法归属任何根：返回空数组（安全跳过）。
 */
function resolveStructuredRefRoots(
  rootKey: unknown,
  folders: readonly StructuredWorkspaceFolder[],
): StructuredRefTarget[] {
  const key = typeof rootKey === 'string' ? rootKey.trim() : '';
  const main = folders.find((f) => f.kind === 'main');
  if (!key || key === 'main') {
    const candidates: StructuredRefTarget[] = [];
    if (main) {
      candidates.push({ rootAbs: path.resolve(main.absPath), kind: 'main' });
    }
    for (const f of folders) {
      if (f.kind === 'reference') {
        candidates.push({ rootAbs: path.resolve(f.absPath), kind: 'reference' });
      }
    }
    return candidates;
  }
  const resolved = path.resolve(key);
  // info 主根判定用双向 is-inside（大小写不敏感，规避 Windows 盘符大小写漂移）
  if (main && isInsideStructuredRoot(main.absPath, resolved) && isInsideStructuredRoot(resolved, main.absPath)) {
    return [{ rootAbs: path.resolve(main.absPath), kind: 'main' }];
  }
  const ref = folders.find(
    (f) => f.kind === 'reference' && isInsideStructuredRoot(f.absPath, resolved),
  );
  return ref ? [{ rootAbs: path.resolve(ref.absPath), kind: 'reference' }] : [];
}

/** 递归统计目录下文件数（结构化目录引用提示用；跳过噪音目录，仅计数不读内容） */
async function countFilesUnderDir(absDir: string): Promise<number> {
  const entries = await walkWorkspace(
    absDir,
    {
      includeDotDirs: false,
      ignoreDirs: [...STRUCTURED_SKIP_DIRS],
      maxFiles: Number.POSITIVE_INFINITY,
      followLinks: 'never',
      detail: 'minimal',
      order: 'unordered',
      gitignore: createGitignoreCascade(absDir, fsGitignoreIo),
    },
    localWalkIo,
  );
  return entries.reduce((count, entry) => count + (entry.type === 'file' ? 1 : 0), 0);
}

/** 结构化引用行范围（1-based 闭区间；编辑器选区添加时写入 file_ref） */
export type StructuredRefLineRange = { startLine: number; endLine: number };

/**
 * 规范化行范围入参：start 必须为 >=1 的有限数，end 缺省/小于 start 时回落 start；
 * 非法（缺失/非数字/小于 1）返回 null，由调用方回落整文件注入
 */
function normalizeStructuredLineRange(
  startLine: unknown,
  endLine: unknown,
): StructuredRefLineRange | null {
  const start = typeof startLine === 'number' ? startLine : Number(startLine);
  if (!Number.isFinite(start) || start < 1) {
    return null;
  }
  const endNum = typeof endLine === 'number' ? endLine : Number(endLine);
  const end = Number.isFinite(endNum) && endNum >= start ? endNum : start;
  return { startLine: Math.floor(start), endLine: Math.floor(end) };
}

/** 行范围标注后缀：单行 `:N`，跨行 `:N-M` */
function formatStructuredLineRangeSuffix(range: StructuredRefLineRange): string {
  return range.startLine === range.endLine
    ? `:${range.startLine}`
    : `:${range.startLine}-${range.endLine}`;
}

/**
 * 生成单条结构化引用的内容块（复用 @ 引用同款规则：图片内联、文本截断、二进制报元信息）
 * @param lineRange 行范围快照（编辑器选区添加）：仅对文本文件生效，命中有效行数时注入选中行并标注行号后缀
 * @returns 引用块；路径不存在/读取失败返回 null（安全跳过）
 */
async function buildStructuredRefBlock(
  full: string,
  label: string,
  isDir: boolean,
  lineRange?: StructuredRefLineRange | null,
): Promise<string | null> {
  try {
    const stat = await fs.promises.stat(full);
    if (isDir || stat.isDirectory()) {
      const fileCount = await countFilesUnderDir(full);
      return `### 工作区目录: ${label}\n（目录引用，包含 ${fileCount} 个文件；如需文件内容请用工具读取。）\n`;
    }
    if (!stat.isFile()) {
      return null;
    }
    const buf = await fs.promises.readFile(full);
    const ext = path.extname(full).slice(1).toLowerCase();
    if (INLINE_IMAGE_EXTS.has(ext) && buf.length > 0 && buf.length <= INLINE_IMAGE_MAX_BYTES) {
      const mime = mimeForInlineImage(ext);
      const b64 = buf.toString('base64');
      return `### Attached image: ${label}\n![${path.basename(full)}](data:${mime};base64,${b64})\n`;
    }
    if (!buf.includes(0)) {
      let content = buf.toString('utf8');
      let blockLabel = label;
      // info 行范围快照（编辑器选区添加）：命中有效行数时仅注入选中行并标注行号后缀；
      // info start 越界（文件被外部改动变短）时回落整文件注入，避免注入空内容
      if (lineRange) {
        const rawLines = content.split('\n');
        // 文件以换行结尾时 split 会多出末尾空串，按有效行数（去掉该空串）计
        const totalLines =
          rawLines.length > 0 && rawLines[rawLines.length - 1] === ''
            ? rawLines.length - 1
            : rawLines.length;
        if (lineRange.startLine <= totalLines) {
          const end = Math.min(lineRange.endLine, totalLines);
          const effective: StructuredRefLineRange = { startLine: lineRange.startLine, endLine: end };
          content = rawLines.slice(lineRange.startLine - 1, end).join('\n');
          blockLabel = `${label}${formatStructuredLineRangeSuffix(effective)}`;
        }
      }
      if (content.length > MAX_FILE_CONTENT_CHARS) {
        content = `${content.slice(0, MAX_FILE_CONTENT_CHARS)}\n... (truncated, total ${content.length} chars)`;
      }
      return `### 工作区文件: ${blockLabel}\n\`\`\`\n${content}\n\`\`\`\n`;
    }
    return `### 工作区文件: ${label}\n（二进制文件，${buf.length} 字节 — 已引用路径，可通过工具读取。）\n`;
  } catch {
    return null;
  }
}

/**
 * 构建结构化根集合：主项目恒在首位（rootKey='main'），参考项目按规范化绝对路径派生 rootKey
 * @param workspaceRoot 主工作区根（缺省时不含主项目）
 * @param referenceRoots 参考项目根绝对路径列表
 */
export function buildStructuredWorkspaceFolders(
  workspaceRoot: string | undefined,
  referenceRoots?: readonly string[],
): StructuredWorkspaceFolder[] {
  const folders: StructuredWorkspaceFolder[] = [];
  if (workspaceRoot) {
    folders.push({ rootKey: 'main', absPath: workspaceRoot, kind: 'main' });
  }
  for (const root of referenceRoots ?? []) {
    if (typeof root !== 'string' || root.trim().length === 0) {
      continue;
    }
    folders.push({ rootKey: normalizeStructuredRootKey(root), absPath: root, kind: 'reference' });
  }
  return folders;
}

/**
 * 基于结构化 parts（file_ref/image_ref，可携带 rootKey/isDir）展开引用：
 * 主项目按相对路径 label、参考项目按绝对路径 label 注入文件内容或目录提示；
 * relPath='.' 表示工作区根自身（根引用）：主项目用根名、参考项目用根绝对路径 label 注入目录提示；
 * 无 rootKey 的相对路径在主根未命中时跨根回退到参考根（显式 rootKey 不回退）；
 * 位于工作区/参考根之外或读取失败的引用安全跳过
 * @param text 末条用户消息文本（引用块注入到前部，无命中原样返回）
 * @param parts 末条用户消息结构化 parts（宽松读取，仅处理 file_ref/image_ref）
 * @param folders 工作区根集合（kind 决定 label 形式）
 */
export async function expandStructuredUserRefsWithWorkspaceFiles(
  text: string,
  parts: readonly unknown[],
  folders: readonly StructuredWorkspaceFolder[],
): Promise<string> {
  const blocks: string[] = [];
  const pasteNames: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    if (!part || typeof part !== 'object') {
      continue;
    }
    const p = part as {
      kind?: unknown;
      relPath?: unknown;
      rootKey?: unknown;
      isDir?: unknown;
      startLine?: unknown;
      endLine?: unknown;
      name?: unknown;
      text?: unknown;
      lines?: unknown;
    };
    if (p.kind === 'paste_ref') {
      if (typeof p.name !== 'string' || typeof p.text !== 'string' || p.name.trim().length === 0) {
        continue;
      }
      const lines = typeof p.lines === 'number' && Number.isFinite(p.lines) ? p.lines : countLinesOf(p.text);
      blocks.push(`### 粘贴文本: ${p.name}（${lines} 行）\n\`\`\`\n${p.text}\n\`\`\`\n`);
      pasteNames.push(p.name);
      continue;
    }
    if (p.kind !== 'file_ref' && p.kind !== 'image_ref') {
      continue;
    }
    if (typeof p.relPath !== 'string' || p.relPath.trim().length === 0) {
      continue;
    }
    const rel = p.relPath.replace(/\\/g, '/').replace(/^\.?\//, '');
    const isDir = p.isDir === true;
    // info 根引用（rel='.'）：代表目标工作区根目录自身，注入目录提示且 label 用根名（非参考根相对路径形式）
    const isRootRef = rel === '.';
    // info 行范围快照（编辑器选区添加）：非法/缺失返回 null，等价整文件引用
    const lineRange = normalizeStructuredLineRange(p.startLine, p.endLine);
    // info 按候选根顺序尝试：主根未命中时跨根回退到参考根；命中（或已注入去重）即停止本 part
    for (const target of resolveStructuredRefRoots(p.rootKey, folders)) {
      const full = path.resolve(target.rootAbs, rel);
      // info 沙箱校验：解析结果必须仍在目标根内（防 ../ 越界读取）
      if (!isInsideStructuredRoot(target.rootAbs, full)) {
        continue;
      }
      const rootAbsSlash = target.rootAbs.replace(/\\/g, '/').replace(/\/+$/, '');
      // info 主项目按相对路径 label、参考项目按绝对路径 label；根引用（rel='.'）改用根名 / 参考根绝对路径
      const label = isRootRef
        ? target.kind === 'main'
          ? path.basename(target.rootAbs)
          : rootAbsSlash
        : target.kind === 'main'
          ? rel
          : `${rootAbsSlash}/${rel}`;
      // info 去重键含行范围：同一文件的不同选区视为不同引用，各自注入；无行范围时与旧格式一致
      const dedupeKey = lineRange ? `${label}${formatStructuredLineRangeSuffix(lineRange)}` : label;
      // info 同一引用仅注入一次（parts 内重复引用去重）；已注入即视为本 part 处理完毕，避免回退到其他根重复注入
      if (seen.has(dedupeKey)) {
        break;
      }
      const block = await buildStructuredRefBlock(full, label, isDir, lineRange);
      if (block) {
        seen.add(dedupeKey);
        blocks.push(block);
        break;
      }
    }
  }
  if (blocks.length === 0) {
    return text;
  }
  // info 粘贴引用已注入全文：剥离正文里的 #attachment: token（仅剥离已注入的 name）
  const strippedText = pasteNames.length > 0 ? stripPasteRefTokens(text, pasteNames) : text;
  return `${blocks.join('\n')}\n---\n\n${strippedText}`;
}

/**
 * 多根工作区感知段（system 注入）：主项目与参考项目的角色分工与寻址规则说明。
 * 参考项目缺省时返回空串（零注入零漂移，与行为档位段同语义）。
 * @param workspaceRoot 主项目根绝对路径（缺省视为无感知段）
 * @param referenceRoots 参考项目根绝对路径列表
 */
export function buildMultiRootWorkspaceSection(
  workspaceRoot: string | undefined,
  referenceRoots?: readonly string[],
): string {
  const roots = (referenceRoots ?? []).filter((r) => r && r.trim());
  if (!workspaceRoot || roots.length === 0) {
    return '';
  }
  const mainAbs = path.resolve(workspaceRoot).replace(/\\/g, '/').replace(/\/+$/, '');
  const refLines = roots.map((r) => `- ${path.resolve(r).replace(/\\/g, '/').replace(/\/+$/, '')}`).join('\n');
  return [
    '【多根工作区】',
    `主项目（当前任务对象，代码改动默认落在这里）：${mainAbs}`,
    '参考项目（只读学习对象，用于借鉴实现思路/对照 API/复用模式）：',
    refLines,
    '寻址规则：',
    '- 主项目文件用相对路径（read_file/glob/grep/write_file/edit_file 的 relPath）；',
    '- 参考项目文件一律用绝对路径寻址（read_file/glob/grep/list_dir/view_image 均支持；结果返回绝对路径）；',
    `- 参考项目默认与主项目同等可写（写类工具传绝对路径）；若设置关闭了参考项目编辑则只读；`,
    '- run_command 的工作目录默认是主项目根；主项目内可用 cwd 参数指定子目录；参考项目在主项目之外，需在命令内 cd 到其绝对路径执行；',
    '- 修改需求落在主项目，参考项目仅作对照参考，未经用户明确要求不要改动参考项目文件。',
  ].join('\n');
}

/** 默认忽略目录集（依赖/产物/版本控制等噪音目录） */
export const DEFAULT_WORKSPACE_SKIP_DIRS: readonly string[] = [
  'node_modules',
  '.git',
  'dist',
  'out',
  'build',
  '.next',
  '.turbo',
  'coverage',
  '.cache',
];

/**
 * 工作区目录扫描共享缓存：键含完整遍历选项（点目录/忽略集/上限/符号链接），
 * 任一项不同即分属不同分区；策略为 TTL 1000ms / 最多 16 条 / 64MiB，空结果带再校验。
 */
const workspaceScanCache = new FsScanCache();

/** 本地文件系统 WalkIo（枚举/计数共用；gitignore 读取经级联自带 IO） */
const localWalkIo: WalkIo = {
  async readdir(dir) {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    return entries.map((entry) => ({
      name: entry.name,
      isDirectory: entry.isDirectory(),
      isFile: entry.isFile(),
      isSymbolicLink: entry.isSymbolicLink(),
    }));
  },
  async stat(target) {
    const stats = await fs.promises.stat(target);
    return { mtimeMs: stats.mtimeMs, size: stats.size, isFile: stats.isFile() };
  },
  join: (...parts) => path.join(...parts),
};

/**
 * 失效工作区目录扫描缓存（写/删/重命名成功后调用）。
 * 无路径清空全部；有路径删除缓存根为其前缀的条目。
 */
export function invalidateWorkspaceScanCache(targetPath?: string): void {
  workspaceScanCache.invalidate(targetPath);
}

/**
 * 批量失效工作区目录扫描缓存（外部文件监听聚合后调用）。
 * @param targetPaths 受影响的绝对路径列表
 */
export function invalidateWorkspaceScanCacheMany(targetPaths: readonly string[]): void {
  workspaceScanCache.invalidateMany(targetPaths);
}

/**
 * 列举工作区相对路径（忽略 node_modules/.git/dist 等噪音目录，上限 maxFiles 文件）。
 * 结果经共享缓存（键含完整遍历选项）复用；空结果在缓存年龄达标时未缓存重跑一次。
 * 异步实现走 walkWorkspace（BFS、波内并发 readdir），IO 不再阻塞主进程。
 * @param opts includeDotDirs 时纳入点开头目录；ignoreDirs 覆盖默认忽略集
 * @param maxFiles 枚举配额上限；传 Infinity 全量枚举
 */
export async function listWorkspaceRelativeFiles(
  root: string,
  maxFiles = 5000,
  opts?: { includeDotDirs?: boolean; ignoreDirs?: string[] },
): Promise<string[]> {
  // info 直接传递数组（缓存键对 ignoreDirs 顺序无关，无需 Set 去重中转）
  const skipDirs = opts?.ignoreDirs ?? DEFAULT_WORKSPACE_SKIP_DIRS;
  const walkOptions: FsWalkOptions = {
    includeDotDirs: Boolean(opts?.includeDotDirs),
    ignoreDirs: skipDirs,
    maxFiles,
    followLinks: false,
    respectGitignore: true,
  };
  return runCachedScanAsync(
    workspaceScanCache,
    root,
    walkOptions,
    async (scanRoot, scanOptions) => {
      // info order=path：层内字典序保证确定性（浅层优先的 BFS 截断语义）
      const entries = await walkWorkspace(
        scanRoot,
        {
          includeDotDirs: scanOptions.includeDotDirs,
          ignoreDirs: scanOptions.ignoreDirs,
          maxFiles: scanOptions.maxFiles,
          followLinks: 'never',
          detail: 'minimal',
          order: 'path',
          gitignore: createGitignoreCascade(scanRoot, fsGitignoreIo),
        },
        localWalkIo,
      );
      return entries.filter((entry) => entry.type === 'file').map((entry) => entry.rel);
    },
  );
}

/** 树摘要资源/二进制扩展名过滤名单 */
const TREE_SUMMARY_ASSET_EXTS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'svg', 'woff', 'woff2', 'ttf', 'eot',
  'mp3', 'mp4', 'mov', 'pdf', 'zip', 'gz',
]);

/** lock 文件 basename 规则（yarn.lock / package-lock.json / pnpm-lock.yaml / *.lock） */
function isLockFileBasename(basename: string): boolean {
  return (
    basename.endsWith('.lock') ||
    basename === 'yarn.lock' ||
    basename.startsWith('package-lock.') ||
    basename.startsWith('pnpm-lock.')
  );
}

/** 树摘要 Trie 节点（children Map 结构） */
interface TreeSummaryNode {
  children: Map<string, TreeSummaryNode>;
  isFile: boolean;
}

/** 新建 Trie 节点 */
function newTreeNode(): TreeSummaryNode {
  return { children: new Map(), isFile: false };
}

/** 统计子树内文件数（聚合展示用） */
function countTreeFiles(node: TreeSummaryNode): number {
  let n = 0;
  for (const child of node.children.values()) {
    if (child.isFile && child.children.size === 0) {
      n += 1;
    } else {
      n += countTreeFiles(child);
    }
  }
  return n;
}

/**
 * 工作区树状摘要（workspaceContextExpand 结构）：
 * 一行一文件 + depth>=3 且文件数>10 的目录聚合为 `dir/ (N files)` +
 * maxLines 硬顶 + truncated 标记；资产/lock 文件过滤后仅在总数缺失上体现
 * @param files 工作区相对路径列表（listWorkspaceRelativeFiles 产出）
 * @param maxLines 摘要行数上限（默认 150）
 */
export function buildWorkspaceTreeSummary(files: string[], maxLines = 150): string {
  // info 资产/二进制/lock 文件先过滤（与 ASSET_EXTS 语义一致）
  const codeFiles = files.filter((f) => {
    const idx = f.lastIndexOf('.');
    if (idx >= 0 && TREE_SUMMARY_ASSET_EXTS.has(f.slice(idx + 1).toLowerCase())) {
      return false;
    }
    const slashIdx = f.lastIndexOf('/');
    const basename = slashIdx < 0 ? f : f.slice(slashIdx + 1);
    return !isLockFileBasename(basename);
  });
  const root = newTreeNode();
  for (const f of codeFiles) {
    const segments = f.split('/');
    let node = root;
    for (const seg of segments) {
      let child = node.children.get(seg);
      if (!child) {
        child = newTreeNode();
        node.children.set(seg, child);
      }
      node = child;
    }
    node.isFile = true;
  }
  // info DFS 渲染：文件优先于目录（base 排序）；行满硬停并打 truncated 标记
  const lines: string[] = [];
  let truncated = false;
  const walk = (node: TreeSummaryNode, prefix: string, depth: number): void => {
    if (truncated) {
      return;
    }
    const entries = [...node.children.entries()].sort((a, b) => {
      const fileA = a[1].isFile && a[1].children.size === 0 ? 0 : 1;
      const fileB = b[1].isFile && b[1].children.size === 0 ? 0 : 1;
      return fileA - fileB || a[0].localeCompare(b[0], 'en', { sensitivity: 'base' });
    });
    for (const [name, child] of entries) {
      if (lines.length >= maxLines) {
        truncated = true;
        return;
      }
      const isLeafFile = child.isFile && child.children.size === 0;
      if (isLeafFile) {
        lines.push(`${prefix}${name}`);
        continue;
      }
      const fc = countTreeFiles(child);
      // info 深层大目录聚合（depth>=3 且 >10 文件不再展开）
      if (depth >= 3 && fc > 10) {
        lines.push(`${prefix}${name}/ (${fc} files)`);
      } else {
        lines.push(`${prefix}${name}/`);
        walk(child, `${prefix}  `, depth + 1);
      }
      if (lines.length >= maxLines) {
        truncated = true;
        return;
      }
    }
  };
  walk(root, '', 0);
  const parts = [...lines];
  if (truncated) {
    parts.push(`… (truncated, ${codeFiles.length} code files total)`);
  }
  return parts.join('\n');
}

/**
 * 深拷贝消息列表并将最后一条 user 消息展开（仅影响发往模型的副本）
 * @param knownFiles 可选的工作区文件列表（透传给 @ 引用展开复用，缺省时自枚举）
 * @param referenceRoots 参考项目根列表（结构化引用按 rootKey 解析到多根）
 */
export async function cloneMessagesWithExpandedLastUser<
  T extends { role: string; content: string; parts?: unknown[] },
>(
  messages: T[],
  workspaceRoot?: string,
  knownFiles?: string[],
  referenceRoots?: string[],
): Promise<T[]> {
  if (!workspaceRoot) {
    return messages;
  }
  const clone = messages.map((m) => ({ ...m }));
  for (let i = clone.length - 1; i >= 0; i -= 1) {
    if (clone[i].role === 'user') {
      const current = clone[i];
      const parts = Array.isArray(current.parts) ? current.parts : [];
      // info 末条 user 带结构化 parts 时按 file_ref/image_ref 展开（支持参考项目 rootKey）；
      // info 否则回退文本 @ 扫描——两条路径互斥，保证引用不重复注入
      const content =
        parts.length > 0
          ? await expandStructuredUserRefsWithWorkspaceFiles(
              current.content,
              parts,
              buildStructuredWorkspaceFolders(workspaceRoot, referenceRoots),
            )
          : await expandUserTextWithWorkspaceFiles(current.content, workspaceRoot, knownFiles);
      clone[i] = { ...current, content };
      break;
    }
  }
  return clone;
}
