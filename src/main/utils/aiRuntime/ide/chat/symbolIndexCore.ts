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

/** 单文件索引条目（mtime 用于失效判定） */
export type SymbolFileEntry = {
  /** 文件 mtime（毫秒） */
  mtimeMs: number;
  /** 文件内提取出的符号列表 */
  symbols: SymbolEntry[];
};

/** 符号扫描参与的语言扩展（源码文本文件） */
export const SYMBOL_FILE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go', '.rs',
  '.java', '.kt', '.swift', '.c', '.h', '.cpp', '.hpp', '.cs', '.php', '.rb',
]);

/** 符号扫描文件数上限 */
export const MAX_SYMBOL_FILES = 400;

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

/** 符号索引存储形状（root → relPath → 条目） */
export type SymbolIndexStore = {
  /** 读取某工作区根的索引（无则返回 undefined） */
  get(root: string): Map<string, SymbolFileEntry> | undefined;
  /** 写入某文件的索引条目（索引不存在时惰性建根） */
  set(root: string, relPath: string, entry: SymbolFileEntry): void;
  /** 清空某工作区根的索引（切根/容量淘汰用） */
  clear(root: string): void;
  /** 清空全部工作区索引（IDE 数据目录重置用） */
  clearAll(): void;
};

/** 创建符号索引存储（模块级单例由 Rpc 层持有） */
export function createSymbolIndexStore(): SymbolIndexStore {
  const byRoot = new Map<string, Map<string, SymbolFileEntry>>();
  return {
    get: (root) => byRoot.get(root),
    set: (root, relPath, entry) => {
      let fileMap = byRoot.get(root);
      if (!fileMap) {
        fileMap = new Map();
        byRoot.set(root, fileMap);
      }
      fileMap.set(relPath, entry);
    },
    clear: (root) => {
      byRoot.delete(root);
    },
    clearAll: () => {
      byRoot.clear();
    },
  };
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
