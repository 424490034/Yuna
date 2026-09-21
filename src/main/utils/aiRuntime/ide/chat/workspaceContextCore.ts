/**
 * workspaceContextCore — @工作区文件引用展开纯核心（洋葱圈 Core 层）
 * 参考 Yuna workspaceContextExpand：
 * 渲染层 file chip 发送 wire 文本 `@相对路径`，主进程扫描最后一条用户消息，
 * 命中工作区真实文件时把文件内容注入到消息前部（仅影响发往模型的副本，不改落库内容）
 */

import fs from 'node:fs';
import path from 'node:path';

/** 内联图片上限（2MB）与扩展名白名单 */
const INLINE_IMAGE_MAX_BYTES = 2_000_000;
const INLINE_IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']);

/** @ 引用注入的单文件内容上限（防止大文件撑爆上下文） */
const MAX_FILE_CONTENT_CHARS = 60_000;

/**
 * 用已知相对路径集合对文本做 @ 前缀匹配（最长路径优先，验证真实存在性）
 * @returns 按出现顺序的去重路径列表
 */
export function collectAtWorkspacePathsInText(
  text: string,
  knownRelativePaths: string[],
): string[] {
  const paths = [...new Set(knownRelativePaths.map((p) => p.replace(/\\/g, '/')))].sort(
    (a, b) => b.length - a.length,
  );
  const seen = new Set<string>();
  const order: string[] = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] === '@' || text[i] === '\uFF03') {
      const rest = text.slice(i + 1);
      const hit = paths.find((p) => rest.startsWith(p));
      if (hit) {
        if (!seen.has(hit)) {
          seen.add(hit);
          order.push(hit);
        }
        i += 1 + hit.length;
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
export function expandUserTextWithWorkspaceFiles(
  text: string,
  workspaceRoot: string,
  knownFiles?: string[],
): string {
  let known: string[];
  try {
    if (knownFiles) {
      // info 同轮复用调用方已枚举的文件列表（毫秒窗口内文件系统不变，结果等价）
      known = knownFiles;
    } else {
      // info 全量枚举：@ 引用需精确验证路径存在，配额截断会让根级/后字母序路径（如 package.json）展开失败
      known = listWorkspaceRelativeFiles(workspaceRoot, Infinity);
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
      const stat = fs.statSync(full);
      if (!stat.isFile()) {
        continue;
      }
      const buf = fs.readFileSync(full);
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

/**
 * 列举工作区相对路径（忽略 node_modules/.git/dist 等噪音目录，上限 maxFiles 文件）
 * @param opts includeDotDirs 时纳入点开头目录；ignoreDirs 覆盖默认忽略集
 * @param maxFiles 枚举配额上限；传 Infinity 全量枚举（
 *   截断只发生在匹配/展示之后，枚举阶段截断会让大仓库后字母序目录整树漏出候选集）
 */
export function listWorkspaceRelativeFiles(
  root: string,
  maxFiles = 5000,
  opts?: { includeDotDirs?: boolean; ignoreDirs?: string[] },
): string[] {
  const SKIP_DIRS = new Set(
    opts?.ignoreDirs ?? [
      'node_modules',
      '.git',
      'dist',
      'out',
      'build',
      '.next',
      '.turbo',
      'coverage',
      '.cache',
    ],
  );
  const out: string[] = [];
  const walk = (dir: string, prefix: string): void => {
    if (out.length >= maxFiles) {
      return;
    }
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    // info 确定性枚举：当前层文件先收集，子目录再按字典序下钻（浅层优先），
    // info 深层大目录填满配额时根级/浅层文件不漏枚举
    const fileNames = entries
      .filter((e) => e.isFile())
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b));
    const dirNames = entries
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b));
    for (const name of fileNames) {
      if (out.length >= maxFiles) {
        return;
      }
      out.push(prefix ? `${prefix}/${name}` : name);
    }
    for (const name of dirNames) {
      if (out.length >= maxFiles) {
        return;
      }
      if (SKIP_DIRS.has(name)) {
        continue;
      }
      if (name.startsWith('.') && !opts?.includeDotDirs) {
        continue;
      }
      walk(path.join(dir, name), prefix ? `${prefix}/${name}` : name);
    }
  };
  walk(root, '');
  return out;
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
 */
export function cloneMessagesWithExpandedLastUser<
  T extends { role: string; content: string },
>(messages: T[], workspaceRoot?: string, knownFiles?: string[]): T[] {
  if (!workspaceRoot) {
    return messages;
  }
  const clone = messages.map((m) => ({ ...m }));
  for (let i = clone.length - 1; i >= 0; i -= 1) {
    if (clone[i].role === 'user') {
      clone[i] = {
        ...clone[i],
        content: expandUserTextWithWorkspaceFiles(
          clone[i].content,
          workspaceRoot,
          knownFiles,
        ),
      };
      break;
    }
  }
  return clone;
}
