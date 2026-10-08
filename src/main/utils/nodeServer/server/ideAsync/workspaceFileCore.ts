/**
 * workspaceFileCore — .yuna-workspace 工作区文件序列化/解析纯函数（无 Electron 依赖）。
 *
 * 文件格式（.yuna-workspace 工作区文件语义）：
 *   { "folders": [{ "path": "." , "name": "main" }, { "path": "../lib" }] }
 * - folders[0] 恒为主项目
 * - 相对路径基准 = 工作区文件所在目录；"." 表示文件所在目录自身
 * - untitled 临时文件写绝对路径；保存时改写为相对路径（跨盘符回退绝对）
 */

import path from 'node:path';

/** 组合工作区文件扩展名（文件关联注册与 argv 识别共用） */
export const WORKSPACE_FILE_EXT = '.yuna-workspace';

/**
 * info 从命令行参数提取 .yuna-workspace 组合工作区文件绝对路径
 *
 * Windows 文件关联双击/右键打开时系统以 argv 形式传入绝对路径；
 * 仅接受绝对路径且后缀匹配（大小写不敏感），自动剥离引号包裹。
 */
export function extractWorkspaceFilePathsFromArgv(argv: string[]): string[] {
  const result: string[] = [];
  for (const raw of argv) {
    const trimmed = raw.trim().replace(/^"(.*)"$/, '$1');
    if (!path.isAbsolute(trimmed)) {
      continue;
    }
    if (!trimmed.toLowerCase().endsWith(WORKSPACE_FILE_EXT)) {
      continue;
    }
    result.push(path.resolve(trimmed));
  }
  return result;
}

/** path 相对化：同盘符返回正斜杠相对路径（含 `../` 上跳）；跨盘符返回规范化绝对路径；同目录写 "." */
function relativize(fromDir: string, toPath: string): string {
  const rel = path.relative(fromDir, toPath);
  if (rel === '') {
    return '.';
  }
  // info 跨盘符（如 D:→E:）时 relative 返回绝对路径，直接保留；其余（含 ../ 上跳）均为合法相对路径
  if (path.isAbsolute(rel)) {
    return path.normalize(toPath);
  }
  // info 工作区文件跨平台交换，统一正斜杠（Windows path.relative 产生反斜杠）
  return rel.replace(/\\/g, '/');
}

/** 取目录名（basename），供保存文件时生成主项目 name 字段 */
function basenameOf(p: string): string {
  const parts = p.replace(/\\/g, '/').split('/').filter(Boolean);
  return parts[parts.length - 1] ?? p;
}

/**
 * untitled 组合工作区序列化（临时文件）：folders 全部绝对路径，主项目在前。
 */
export function serializeUntitledFolders(folderAbsPaths: string[]): string {
  return JSON.stringify(
    {
      folders: folderAbsPaths.map((abs) => ({ path: path.normalize(abs) })),
    },
    null,
    2,
  );
}

/**
 * 保存序列化：主项目与参考项目统一写相对 targetDir 的路径（跨盘符回退绝对），
 * name 取目录自定义名（nameOf 命中时）或目录名；文件保存在主项目内部时主项目路径自然退化为 "."。
 */
export function serializeWorkspaceFoldersForSave(params: {
  mainRoot: string;
  refPaths: string[];
  targetDir: string;
  /** info 可选：按绝对路径返回条目自定义展示名（用于原地回写时保留文件中已有的 name） */
  nameOf?: (absPath: string) => string | undefined;
}): string {
  const { mainRoot, refPaths, targetDir, nameOf } = params;
  const nameOfAbs = (abs: string): string => nameOf?.(abs) ?? basenameOf(abs);
  return JSON.stringify(
    {
      folders: [
        { path: relativize(targetDir, mainRoot), name: nameOfAbs(mainRoot) },
        ...refPaths.map((abs) => ({ path: relativize(targetDir, abs), name: nameOfAbs(abs) })),
      ],
    },
    null,
    2,
  );
}

/** 解析成功结果：主项目根 + 参考项目绝对路径列表（保持文件顺序）；name 为条目携带的自定义展示名（缺失时缺省） */
export type ParsedWorkspaceFile =
  | {
      ok: true;
      mainRoot: string;
      /** folders[0] 的自定义名（无/非串时缺省） */
      mainName?: string;
      refPaths: string[];
      /** 参考项目条目（绝对路径 + 可选自定义名，保持文件顺序） */
      refEntries: Array<{ absPath: string; name?: string }>;
    }
  | { ok: false; error: string };

/**
 * 容错剥离 JSON 文本中的注释：// 行注释与 /* 块注释。
 * 逐字符状态机实现，字符串字面量（含转义）内的 // 与 /* 不误剥。
 */
function stripJsonComments(text: string): string {
  let out = '';
  // info inString：当前处于字符串字面量内；escaped：上一字符为反斜杠转义
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    // info 行注释：吞到换行为止（换行保留，维持行号可读性）
    if (ch === '/' && next === '/') {
      i += 1;
      while (i + 1 < text.length && text[i + 1] !== '\n') {
        i += 1;
      }
      continue;
    }
    // info 块注释：吞到 */ 为止（替换为空格避免相邻记号粘连）
    if (ch === '/' && next === '*') {
      i += 2;
      while (i + 1 < text.length && !(text[i] === '*' && text[i + 1] === '/')) {
        i += 1;
      }
      i += 1;
      out += ' ';
      continue;
    }
    if (ch === '"') {
      inString = true;
    }
    out += ch;
  }
  return out;
}

/**
 * 剥离对象/数组字面量中的尾逗号（`, }` / `, ]` → `}` / `]`）。
 * 逐字符状态机跳过字符串字面量内容，字符串内的逗号与括号不参与判定。
 */
function stripTrailingCommas(text: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    // info 逗号前瞻：跳过空白后的下一个非空字符为 }/] 时判定为尾逗号，丢弃
    if (ch === ',') {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) {
        j += 1;
      }
      const following = text[j];
      if (following === '}' || following === ']') {
        continue;
      }
    }
    out += ch;
  }
  return out;
}

/**
 * 解析 .yuna-workspace 文件内容：相对路径按文件所在目录还原为绝对路径。
 * JSON.parse 失败时容错重试（剥离 // 与块注释、剥对象/数组尾逗号后重 parse），
 * 仍失败 / folders 非数组 / 空 folders / 条目缺 path 均拒绝。
 */
export function parseWorkspaceFileContent(
  content: string,
  configAbsPath: string,
): ParsedWorkspaceFile {
  let raw: unknown;
  // info 剥离 UTF-8 BOM：Windows 记事本/PowerShell 写出的文件常带 BOM，JSON.parse 会因此失败
  const clean = content.replace(/^\uFEFF/, '');
  try {
    raw = JSON.parse(clean);
  } catch {
    // info 容错重试：手工编辑常见残缺（注释/尾逗号）剥离后再 parse；仍失败才拒绝
    try {
      raw = JSON.parse(stripTrailingCommas(stripJsonComments(clean)));
    } catch {
      return { ok: false, error: 'invalid-workspace-file' };
    }
  }
  const folders = (raw as { folders?: unknown })?.folders;
  if (!Array.isArray(folders) || folders.length === 0) {
    return { ok: false, error: 'invalid-workspace-file' };
  }
  const baseDir = path.dirname(configAbsPath);
  // info 条目收集：path 必填校验 + 可选 name 收窄（空串/非串丢弃）
  const entries: Array<{ path: string; name?: string }> = [];
  for (const item of folders) {
    if (!item || typeof item !== 'object') {
      return { ok: false, error: 'invalid-workspace-file' };
    }
    const rec = item as { path?: unknown; name?: unknown };
    if (typeof rec.path !== 'string' || !rec.path.trim()) {
      return { ok: false, error: 'invalid-workspace-file' };
    }
    const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : undefined;
    entries.push(name ? { path: rec.path, name } : { path: rec.path });
  }
  // info 解析产物：主根 + 参考条目双形态（refPaths 供快照落库，refEntries 供响应层带 name 展示）
  const toAbs = (p: string): string =>
    path.isAbsolute(p) ? path.normalize(p) : path.resolve(baseDir, p);
  const mainName = entries[0].name;
  const mainRoot = toAbs(entries[0].path);
  const refEntries = entries.slice(1).map((e) =>
    e.name ? { absPath: toAbs(e.path), name: e.name } : { absPath: toAbs(e.path) },
  );
  return {
    ok: true,
    mainRoot,
    ...(mainName ? { mainName } : {}),
    refPaths: refEntries.map((e) => e.absPath),
    refEntries,
  };
}
