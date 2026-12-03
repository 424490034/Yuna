/**
 * 磁盘命令发现内核
 *
 * 口径：
 * - 扫描 `.yuna/commands`、`.claude/commands`、`.opencode/commands` 三个目录；
 * - 文件名去 `.md` 即斜杠触发词，frontmatter 解析 name/description/invocation；
 * - 正文支持 `$ARGUMENTS` 等宏占位，替换由轮次预处理负责；
 * - 同名先扫描到的目录优先，项目级优先于用户级。
 */
import {
	parseMarkdownFrontmatter,
	stripMarkdownFrontmatter,
} from './markdownFrontmatterCore';

/** 磁盘命令目录（相对工作区根/用户主目录；顺序即优先级） */
export const DISK_COMMAND_DIRS: readonly string[] = [
  '.yuna/commands',
  '.claude/commands',
  '.opencode/commands',
];

/** 发现到的命令条目 */
export interface DiscoveredCommandEntry {
  /** 命令名（frontmatter name 或文件名） */
  name: string;
  /** 斜杠触发词（不含 /） */
  slash: string;
  /** 命令正文模板 */
  body: string;
  /** 注入方式（prompt=按需说明；缺省 template=宏展开替换用户文本） */
  invocation?: 'prompt';
  /** 侧路问答命令（frontmatter side: true；侧问不写入主会话） */
  side?: boolean;
  /** 是否启用位置参数替换（frontmatter positionalArgs: true 或 args: positional） */
  positionalArgs?: boolean;
  /** 说明 */
  description?: string;
  /** 命令所在目录绝对路径（prompt 模式目录宏替换） */
  commandDir: string;
}

/** 扫描依赖（目录项只读最小形状） */
export interface CommandScanDeps {
  /** 读取目录项 */
  readdir: (dirAbs: string) => Promise<Array<{ name: string; isFile: boolean }>>;
  /** 读取文件文本 */
  readFile: (fileAbs: string) => Promise<string>;
}

/** 解析命令 frontmatter（name/description/invocation/side，兼容 YAML 与 BOM） */
export function parseCommandFrontmatter(content: string): {
  name?: string;
  description?: string;
  invocation?: string;
  side?: boolean;
  positionalArgs?: boolean;
} {
  const { meta } = parseMarkdownFrontmatter(content);
  /** 是否声明位置参数（兼容 positionalArgs / positional-args / args: positional） */
  const positionalArgs =
    meta.positionalargs === 'true' ||
    meta['positional-args'] === 'true' ||
    meta.args === 'positional';
  return {
    ...(meta.name ? { name: meta.name } : {}),
    ...(meta.description ? { description: meta.description } : {}),
    ...(meta.invocation ? { invocation: meta.invocation } : {}),
    // info YAML 布尔值在统一元数据层转字符串，`side: true` 归一为布尔标记
    ...(meta.side === 'true' ? { side: true } : {}),
    ...(positionalArgs ? { positionalArgs: true } : {}),
  };
}

/** 剥离命令 frontmatter 段 */
export function stripCommandFrontmatter(content: string): string {
  return stripMarkdownFrontmatter(content);
}

/** 扫描单个命令目录（缺失或读失败返回空数组） */
export async function scanCommandDirectory(params: {
  dirAbs: string;
  deps: CommandScanDeps;
}): Promise<DiscoveredCommandEntry[]> {
  const out: DiscoveredCommandEntry[] = [];
  let entries: Array<{ name: string; isFile: boolean }>;
  try {
    entries = await params.deps.readdir(params.dirAbs);
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (!entry.isFile || !/\.md$/i.test(entry.name)) {
      continue;
    }
    try {
      const raw = await params.deps.readFile(joinPath(params.dirAbs, entry.name));
      const meta = parseCommandFrontmatter(raw);
      const slash = entry.name.replace(/\.md$/i, '');
      const body = stripCommandFrontmatter(raw).trim();
      if (!slash || !body) {
        continue;
      }
      out.push({
        name: meta.name || slash,
        slash,
        body,
        ...(meta.invocation === 'prompt' ? { invocation: 'prompt' as const } : {}),
        ...(meta.side ? { side: true } : {}),
        ...(meta.positionalArgs ? { positionalArgs: true } : {}),
        ...(meta.description ? { description: meta.description } : {}),
        commandDir: params.dirAbs,
      });
    } catch {
      continue;
    }
  }
  return out;
}

/** 目录拼接（统一分隔符，避免依赖平台路径模块） */
function joinPath(dirAbs: string, name: string): string {
  const sep = dirAbs.includes('\\') && !dirAbs.includes('/') ? '\\' : '/';
  return `${dirAbs.replace(/[\\/]+$/, '')}${sep}${name}`;
}

/** 扫描多个命令目录（同名先扫描到的优先） */
export async function scanCommandDirectories(params: {
  dirsAbs: readonly string[];
  deps: CommandScanDeps;
}): Promise<DiscoveredCommandEntry[]> {
  const out: DiscoveredCommandEntry[] = [];
  const seen = new Set<string>();
  for (const dirAbs of params.dirsAbs) {
    const entries = await scanCommandDirectory({ dirAbs, deps: params.deps });
    for (const entry of entries) {
      const key = entry.slash.toLowerCase();
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      out.push(entry);
    }
  }
  return out;
}

/**
 * 合并项目级与用户级命令
 *
 * @param params project 项目级条目、user 用户级条目、takenSlash 设置域已占用的触发词
 * @returns 合并结果（同名按项目级 > 用户级 > 设置域的顺序取舍）
 */
export function mergeDiscoveredCommands(params: {
  project: readonly DiscoveredCommandEntry[];
  user: readonly DiscoveredCommandEntry[];
  takenSlash: ReadonlySet<string>;
}): DiscoveredCommandEntry[] {
  const taken = new Set([...params.takenSlash].map((slash) => slash.toLowerCase()));
  const out: DiscoveredCommandEntry[] = [];
  for (const entry of [...params.project, ...params.user]) {
    const key = entry.slash.toLowerCase();
    if (taken.has(key)) {
      continue;
    }
    taken.add(key);
    out.push(entry);
  }
  return out;
}
