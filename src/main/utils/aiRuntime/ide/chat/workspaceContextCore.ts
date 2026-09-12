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
 * 展开单条用户文本中的 @ 引用为文件内容块（图片转 base64 内联，二进制仅报元信息）
 * @returns 展开后的文本（无命中时原样返回）
 */
export function expandUserTextWithWorkspaceFiles(
  text: string,
  workspaceRoot: string,
): string {
  let known: string[];
  try {
    // info 全量枚举：@ 引用需精确验证路径存在，配额截断会让根级/后字母序路径（如 package.json）展开失败
    known = listWorkspaceRelativeFiles(workspaceRoot, Infinity);
  } catch {
    return text;
  }
  const refs = collectAtWorkspacePathsInText(text, known);
  if (refs.length === 0) {
    return text;
  }
  const blocks: string[] = [];
  for (const rel of refs) {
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
 *   （glob 工具传 Async 对齐集：仅 .git/node_modules/.hg/.svn/.jj）
 * @param maxFiles 枚举配额上限；传 Infinity 全量枚举（对齐 Async executeGlob：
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

/**
 * 工作区树状摘要（压缩缩进树：目录聚合 + 每目录文件行 + 资产/二进制过滤 + 行数上限）
 * 服务系统提示注入，让模型开局即知项目结构
 * @param files 工作区相对路径列表（listWorkspaceRelativeFiles 产出）
 * @param maxLines 摘要行数上限
 */
export function buildWorkspaceTreeSummary(files: string[], maxLines = 120): string {
  // info 资产/二进制/lock 文件先过滤
  const codeFiles = files.filter((f) => {
    const idx = f.lastIndexOf('.');
    if (idx >= 0 && TREE_SUMMARY_ASSET_EXTS.has(f.slice(idx + 1).toLowerCase())) {
      return false;
    }
    const slashIdx = f.lastIndexOf('/');
    const basename = slashIdx < 0 ? f : f.slice(slashIdx + 1);
    return !isLockFileBasename(basename);
  });
  // info 按目录分桶（根级文件归 '(root)'）
  const byDir = new Map<string, string[]>();
  for (const f of codeFiles) {
    const idx = f.lastIndexOf('/');
    const dir = idx < 0 ? '(root)' : f.slice(0, idx);
    const name = idx < 0 ? f : f.slice(idx + 1);
    const list = byDir.get(dir) ?? [];
    list.push(name);
    byDir.set(dir, list);
  }
  const lines: string[] = [];
  // info 目录按深度优先字典序输出（浅层在前），目录内文件聚合为一行
  const dirs = [...byDir.keys()].sort((a, b) => {
    const depthA = a === '(root)' ? -1 : a.split('/').length;
    const depthB = b === '(root)' ? -1 : b.split('/').length;
    return depthA - depthB || a.localeCompare(b);
  });
  const totalDirs = dirs.length;
  for (const dir of dirs) {
    if (lines.length >= maxLines) {
      break;
    }
    const names = byDir.get(dir)!;
    const joined = names.join(' ');
    lines.push(`${dir}/  ${joined}`);
  }
  if (totalDirs > maxLines) {
    lines.push('…（结构超限，已截断；可用 glob 工具按需检索）');
  }
  return lines.join('\n');
}

/**
 * 深拷贝消息列表并将最后一条 user 消息展开（仅影响发往模型的副本）
 */
export function cloneMessagesWithExpandedLastUser<
  T extends { role: string; content: string },
>(messages: T[], workspaceRoot?: string): T[] {
  if (!workspaceRoot) {
    return messages;
  }
  const clone = messages.map((m) => ({ ...m }));
  for (let i = clone.length - 1; i >= 0; i -= 1) {
    if (clone[i].role === 'user') {
      clone[i] = {
        ...clone[i],
        content: expandUserTextWithWorkspaceFiles(clone[i].content, workspaceRoot),
      };
      break;
    }
  }
  return clone;
}
