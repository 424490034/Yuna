/**
 * editorPathLinks：编辑器内 Ctrl+点击路径跳转的链接解析纯逻辑。
 * 链路语义见主 spec（specs/ide-editor-commands）：import/require 模块说明符与引号内
 * 工作区相对路径 → 探测真实文件 → 注册为 Monaco 链接 → Ctrl+点击经 EditorOpener 打开 tab。
 */

/** 模块说明符候选扩展名（命中即文件；顺序即优先级） */
export const MODULE_RESOLVE_EXTS = ['.ts', '.tsx', '.d.ts', '.js', '.jsx', '.mjs', '.cjs', '.json'];

/** 目录索引候选（目录名命中后依次探测） */
export const MODULE_RESOLVE_INDEXES = ['/index.ts', '/index.tsx', '/index.js', '/index.jsx'];

/** 提取到的路径链接（range 为 1 起始行列，直接映射 Monaco IRange 单行段） */
export interface PathLink {
  /** 模块说明符或工作区相对路径（原样保留 ./ ../ 前缀） */
  target: string;
  /** 单行 range（列 1 起始，含首尾引号外内均可——此处指向引号内文本） */
  range: { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number };
}

/**
 * 从单行文本提取路径链接。
 * 匹配两类：
 * 1. import/export/require 的引号内模块说明符（仅相对路径 ./ ../ 或工作区内绝对形态不做——后者不可靠）
 * 2. 引号内以 ./ 或 ../ 开头的工作区相对路径（注释/字符串中的文件引用）
 * 裸包名（react 等）不命中——node_modules 解析不在本链路内。
 */
export function extractPathLinks(lineText: string, lineNumber: number): PathLink[] {
  const links: PathLink[] = [];
  // 引号字符串扫描：'...' / "..." / `...`（不做转义精解，取每对引号内文本）
  const quoteRe = /['"`]([^'"`\n]{1,300}?)['"`]/g;
  // import/export ... from 说明符；require()；动态 import()——用于限定「包名 vs 相对路径」判定同源
  const specifierRanges = collectSpecifierRanges(lineText);
  let m: RegExpExecArray | null;
  while ((m = quoteRe.exec(lineText)) != null) {
    const raw = m[1];
    if (!isRelativeSpecifier(raw)) {
      continue;
    }
    const startColumn = m.index + 2; // 开引号后一位（m.index 指向开引号，1 起始列 = index+1，+1 跳过引号）
    const endColumn = m.index + m[0].length; // 闭引号所在 0 起始 index + 长度 = 闭引号前字符的 1 起始下一列
    links.push({
      target: raw,
      range: { startLineNumber: lineNumber, startColumn, endLineNumber: lineNumber, endColumn },
    });
  }
  // 说明符集合外的引号内相对路径已由上面的引号扫描覆盖（相对路径必带 ./ ../ 前缀）。
  // specifierRanges 仅用于将来扩展裸包名跳 node_modules 时精确限定 import 语境；当前保留收集逻辑供复用。
  void specifierRanges;
  return links;
}

/** 判定是否相对模块说明符（./ ../ 开头；Windows 反斜杠形态归一后判定） */
function isRelativeSpecifier(spec: string): boolean {
  const norm = spec.replace(/\\/g, '/');
  return norm.startsWith('./') || norm.startsWith('../');
}

/** 收集 import/require 语境的说明符 range（当前用于保证后续扩展精确性；相对路径扫描不依赖它） */
function collectSpecifierRanges(lineText: string): Array<{ start: number; end: number }> {
  const out: Array<{ start: number; end: number }> = [];
  const re = /(?:\bfrom\s*|\brequire\s*\(\s*|\bimport\s*\(\s*)['"]([^'"]+)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(lineText)) != null) {
    out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/**
 * 解析模块说明符为路径（POSIX 分隔；异步——exists 支持同步布尔或 Promise<boolean>）。
 * 规则：./ ../ 逐级归一 → 直取文件 → 无扩展名按 MODULE_RESOLVE_EXTS 探测 → 目录按 MODULE_RESOLVE_INDEXES。
 * 不存在返回 null（调用方据此决定是否注册链接，防死链）。
 */
export async function resolveModuleSpecifier(
  fromDirAbs: string,
  spec: string,
  exists: (absPath: string) => boolean | Promise<boolean>
): Promise<string | null> {
  // POSIX 归一后按段解析（支持 ../ 上溯与 . 段）
  const base = fromDirAbs.replace(/\\/g, '/').replace(/\/+$/, '');
  const segments = base.split('/');
  for (const seg of spec.replace(/\\/g, '/').split('/')) {
    if (seg === '' || seg === '.') {
      continue;
    }
    if (seg === '..') {
      if (segments.length > 0) {
        segments.pop();
      }
      continue;
    }
    segments.push(seg);
  }
  const joined = segments.join('/');
  // 直取（带扩展名）
  if (/\.[A-Za-z0-9]+$/.test(joined) && (await exists(joined))) {
    return joined;
  }
  // 候选扩展名探测
  for (const ext of MODULE_RESOLVE_EXTS) {
    if (await exists(joined + ext)) {
      return joined + ext;
    }
  }
  // 目录索引探测
  for (const idx of MODULE_RESOLVE_INDEXES) {
    if (await exists(joined + idx)) {
      return joined + idx;
    }
  }
  return null;
}
