/**
 * symbolIndexCore — 工作区符号搜索持久索引纯核心（洋葱圈 Core 层）
 * 职责：符号提取（行级正则）、内存索引存储（mtime 失效）、命中匹配排序。
 * 无 IO：文件读取与 stat 由 Rpc 层完成后喂入，Core 只持有纯数据结构。
 * 参考 Yuna 符号索引思路，复用本项目 workspaceRpc 已有扫描模式定义。
 */

/** 单条符号命中（形状与渲染端 quickOpen 契约一致） */
export type SymbolEntry = {
  /** 符号名 */
  name: string;
  /** 工作区相对路径 */
  path: string;
  /** 行号（1 起） */
  line: number;
  /** 展示标签（function/class/interface/type/enum/const） */
  kind: string;
};

/** 文件 stat 指纹（mtime + size，增量复用的第一道判定） */
export type SymbolFileStat = {
  /** 文件 mtime（毫秒） */
  mtimeMs: number;
  /** 文件字节大小 */
  size: number;
};

/** 单文件索引条目（mtime + size + 内容指纹用于失效判定） */
export type SymbolFileEntry = {
  /** 文件 mtime（毫秒） */
  mtimeMs: number;
  /** 文件字节大小（旧条目缺省时视为需重读） */
  size?: number;
  /** 内容指纹（FNV-1a 十六进制，用于 mtime 抖动但内容未变时复用符号） */
  fingerprint?: string;
  /** 短读采样指纹（头部 + 尾部 + 大小，用于 mtime/size 未变时低成本复用符号） */
  sampleFingerprint?: string;
  /** 文件内提取出的符号列表 */
  symbols: SymbolEntry[];
};

/** 符号扫描参与的语言扩展（源码文本文件） */
export const SYMBOL_FILE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go', '.rs',
  '.java', '.kt', '.swift', '.c', '.h', '.cpp', '.hpp', '.cs', '.php', '.rb',
]);

/** 符号扫描文件数默认上限（有界可配置，超出按降级处理） */
export const DEFAULT_MAX_SYMBOL_FILES = 400;

/** 旧默认上限别名（保留既有引用兼容） */
export const MAX_SYMBOL_FILES = DEFAULT_MAX_SYMBOL_FILES;

/** 归一化符号文件上限：非正整数回退默认值，避免无界扫描 */
export function resolveSymbolFileLimit(value?: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.floor(value);
  }
  return DEFAULT_MAX_SYMBOL_FILES;
}

/** 符号命中上限（渲染端 quickOpen 展示条数） */
export const MAX_SYMBOL_HITS = 60;

/** 单文件扫描行数上限（防超大文件拖慢） */
export const MAX_SYMBOL_SCAN_LINES = 5000;

/** 行级定义模式（跨语言常见声明；kind 为展示标签） */
export const SYMBOL_PATTERNS: Array<{ re: RegExp; kind: string }> = [
  { re: /\b(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/, kind: 'function' },
  { re: /\b(?:export\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/, kind: 'class' },
  { re: /\bexport\s+interface\s+([A-Za-z_$][\w$]*)/, kind: 'interface' },
  { re: /\bexport\s+type\s+([A-Za-z_$][\w$]*)/, kind: 'type' },
  { re: /\b(?:export\s+)?(?:const\s+)?enum\s+([A-Za-z_$][\w$]*)/, kind: 'enum' },
  { re: /\bexport\s+const\s+([A-Za-z_$][\w$]*)\s*[:=]/, kind: 'const' },
  { re: /^\s*def\s+([A-Za-z_][\w]*)\s*\(/, kind: 'function' },
  { re: /^\s*class\s+([A-Za-z_][\w]*)\s*[:(:]/, kind: 'class' },
];

/** 单文件符号提取上限（防病态文件灌爆索引） */
const MAX_SYMBOLS_PER_FILE = 200;

/**
 * 从文件内容提取符号（行级定义模式匹配，每行只取首个命中模式）
 * @param relPath 工作区相对路径
 * @param content 文件文本内容
 */
export function extractSymbolsFromContent(relPath: string, content: string): SymbolEntry[] {
  const lines = content.split(/\r?\n/).slice(0, MAX_SYMBOL_SCAN_LINES);
  const symbols: SymbolEntry[] = [];
  for (let i = 0; i < lines.length && symbols.length < MAX_SYMBOLS_PER_FILE; i += 1) {
    const line = lines[i];
    for (const pattern of SYMBOL_PATTERNS) {
      const m = pattern.re.exec(line);
      if (m?.[1]) {
        symbols.push({ name: m[1], path: relPath, line: i + 1, kind: pattern.kind });
        break;
      }
    }
  }
  return symbols;
}

/** 符号索引存储配置 */
export type SymbolIndexStoreOptions = {
  /** 单根索引条目上限（默认 DEFAULT_MAX_SYMBOL_FILES） */
  maxFiles?: number;
};

/** 符号索引存储形状（root → relPath → 条目） */
export type SymbolIndexStore = {
  /** 当前生效的单根条目上限（可观测，调用方据此判断截断） */
  readonly maxFiles: number;
  /** 读取某工作区根的索引（无则返回 undefined） */
  get(root: string): Map<string, SymbolFileEntry> | undefined;
  /** 写入某文件的索引条目（索引不存在时惰性建根；超上限按最早条目淘汰） */
  set(root: string, relPath: string, entry: SymbolFileEntry): void;
  /** 删除单文件索引条目（文件删除/读取失败自愈用），返回是否实际删除 */
  delete(root: string, relPath: string): boolean;
  /** 清理不在有效文件集合内的旧条目（删除/重命名清理），返回清理数 */
  prune(root: string, validFiles: ReadonlySet<string>): number;
  /** 某工作区根当前条目数 */
  size(root: string): number;
  /** 清空某工作区根的索引（切根/容量淘汰用） */
  clear(root: string): void;
  /** 清空全部工作区索引（IDE 数据目录重置用） */
  clearAll(): void;
};

/** 创建符号索引存储（模块级单例由 Rpc 层持有） */
export function createSymbolIndexStore(options: SymbolIndexStoreOptions = {}): SymbolIndexStore {
  const maxFiles = resolveSymbolFileLimit(options.maxFiles);
  const byRoot = new Map<string, Map<string, SymbolFileEntry>>();
  return {
    maxFiles,
    get: (root) => byRoot.get(root),
    set: (root, relPath, entry) => {
      let fileMap = byRoot.get(root);
      if (!fileMap) {
        fileMap = new Map();
        byRoot.set(root, fileMap);
      }
      // info 已有条目先删除再写入：Map 迭代顺序即最近更新顺序，便于容量淘汰
      if (fileMap.has(relPath)) {
        fileMap.delete(relPath);
      } else if (fileMap.size >= maxFiles) {
        const oldest = fileMap.keys().next();
        if (!oldest.done) {
          fileMap.delete(oldest.value);
        }
      }
      fileMap.set(relPath, entry);
    },
    delete: (root, relPath) => {
      const fileMap = byRoot.get(root);
      if (!fileMap || !fileMap.delete(relPath)) {
        return false;
      }
      if (fileMap.size === 0) {
        byRoot.delete(root);
      }
      return true;
    },
    prune: (root, validFiles) => {
      const fileMap = byRoot.get(root);
      if (!fileMap) {
        return 0;
      }
      let removed = 0;
      for (const rel of [...fileMap.keys()]) {
        if (!validFiles.has(rel)) {
          fileMap.delete(rel);
          removed += 1;
        }
      }
      if (fileMap.size === 0) {
        byRoot.delete(root);
      }
      return removed;
    },
    size: (root) => byRoot.get(root)?.size ?? 0,
    clear: (root) => {
      byRoot.delete(root);
    },
    clearAll: () => {
      byRoot.clear();
    },
  };
}

/**
 * 汇总有效文件的符号池（按文件清单顺序，保持既有匹配排序输入稳定）。
 * @param fileMap 根索引
 * @param files 本次有效文件相对路径（已按路径排序并截断上限）
 */
export function collectSymbolsFromIndex(
  fileMap: Map<string, SymbolFileEntry> | undefined,
  files: readonly string[],
): SymbolEntry[] {
  const out: SymbolEntry[] = [];
  if (!fileMap) {
    return out;
  }
  for (const rel of files) {
    const entry = fileMap.get(rel);
    if (entry) {
      out.push(...entry.symbols);
    }
  }
  return out;
}

/**
 * 符号命中匹配（名称子串命中，前缀命中优先，其次名称、路径字典序）
 * @param symbols 全量符号池
 * @param query 搜索关键词（空串返回空）
 * @param limit 返回条数上限
 */
export function matchSymbolHits(
  symbols: SymbolEntry[],
  query: string,
  limit: number,
): SymbolEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return [];
  }
  return symbols
    .filter((s) => s.name.toLowerCase().includes(q))
    .sort((a, b) => {
      const aPrefix = a.name.toLowerCase().startsWith(q) ? 0 : 1;
      const bPrefix = b.name.toLowerCase().startsWith(q) ? 0 : 1;
      return aPrefix - bPrefix || a.name.localeCompare(b.name) || a.path.localeCompare(b.path);
    })
    .slice(0, limit);
}
