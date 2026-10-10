/**
 * editSyntaxGuardCore — 写文件/编辑文件后的语法回归检查纯核心（洋葱圈 Core 层）
 * ：write_file / edit_file 落盘成功后对新内容做轻量语法检查，
 * 检出问题以提示性警告附加到成功返回文本（成功语义保持 true），
 * 交由主模型在下一步自修复（单次修复，不硬失败以免误报阻塞编辑流程）。
 * 检查分层：JSON 精确解析 → TS/JS 编译器诊断 → 括号平衡启发式降级。
 */

/** 受语法检查支持的扩展名集合（小写） */
const SYNTAX_GUARD_EXTENSIONS = new Set([
  '.json',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
]);

/** 单次报告的语法问题上限（超出丢弃，避免长输出刷屏） */
export const MAX_SYNTAX_ISSUES = 5;

/** 单条语法问题（line 为 1-based 行号） */
export interface EditSyntaxIssue {
  line: number;
  message: string;
}

/** 语法检查结果：checked=false 表示扩展名不受支持未检查 */
export interface EditSyntaxGuardResult {
  checked: boolean;
  ok: boolean;
  source: 'exact' | 'compiler' | 'heuristic';
  issues: EditSyntaxIssue[];
}

/** 未检查场景的统一空结果（ok=true 不产生警告） */
const uncheckedResult: EditSyntaxGuardResult = {
  checked: false,
  ok: true,
  source: 'heuristic',
  issues: [],
};

/** 判断路径是否属于受支持语法检查范围（按扩展名，大小写不敏感） */
export function isSyntaxGuardedPath(relPath: string): boolean {
  const dot = relPath.lastIndexOf('.');
  if (dot < 0) {
    return false;
  }
  return SYNTAX_GUARD_EXTENSIONS.has(relPath.slice(dot).toLowerCase());
}

/** 从 JSON.parse 错误信息提取 1-based 行号（position N 换算），无 position 时回退第 1 行 */
function jsonErrorLine(message: string, content: string): number {
  const match = /position (\d+)/i.exec(message);
  if (!match) {
    return 1;
  }
  const pos = Number(match[1]);
  const clamped = Math.min(pos, Math.max(content.length - 1, 0));
  return content.slice(0, clamped).split('\n').length;
}

/** JSON 语法检查（精确：JSON.parse，错误即确定性问题） */
export function guardJsonSyntax(content: string): EditSyntaxGuardResult {
  try {
    JSON.parse(content);
    return { checked: true, ok: true, source: 'exact', issues: [] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      checked: true,
      ok: false,
      source: 'exact',
      issues: [{ line: jsonErrorLine(message, content), message: `JSON 解析失败: ${message}` }],
    };
  }
}

/** 括号配对表（闭合 → 开启） */
const BRACKET_PAIRS: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

/** 开括号清单（差值统计用） */
const OPEN_BRACKETS = ['(', '[', '{'] as const;

/**
 * 字符串/注释感知的括号平衡启发式检查：
 * 仅统计三类括号差值，差值非零才报（提示性，容忍模板字符串 ${} 等极端误报场景）
 */
export function guardBracketBalance(content: string): EditSyntaxGuardResult {
  const counts: Record<string, number> = { '(': 0, '[': 0, '{': 0 };
  // info 扫描状态机：code 正常态 / 行注释 / 块注释 / 单引号 / 双引号 / 模板字符串
  let state: 'code' | 'line-comment' | 'block-comment' | 'single' | 'double' | 'template' =
    'code';
  let firstProblemLine = 0;
  let line = 1;
  for (let i = 0; i < content.length; i += 1) {
    const ch = content[i];
    const next = content[i + 1];
    if (ch === '\n') {
      line += 1;
    }
    if (state === 'code') {
      if (ch === '/' && next === '/') {
        state = 'line-comment';
        i += 1;
        continue;
      }
      if (ch === '/' && next === '*') {
        state = 'block-comment';
        i += 1;
        continue;
      }
      if (ch === "'") {
        state = 'single';
        continue;
      }
      if (ch === '"') {
        state = 'double';
        continue;
      }
      if (ch === '`') {
        state = 'template';
        continue;
      }
      if ((OPEN_BRACKETS as readonly string[]).includes(ch)) {
        counts[ch] += 1;
        continue;
      }
      const expected = BRACKET_PAIRS[ch];
      if (expected) {
        if (counts[expected] > 0) {
          counts[expected] -= 1;
        } else if (firstProblemLine === 0) {
          firstProblemLine = line;
        }
      }
      continue;
    }
    // info 行注释：到行尾回到 code 态
    if (state === 'line-comment') {
      if (ch === '\n') {
        state = 'code';
      }
      continue;
    }
    // info 块注释：遇 */ 回到 code 态
    if (state === 'block-comment') {
      if (ch === '*' && next === '/') {
        state = 'code';
        i += 1;
      }
      continue;
    }
    // info 字符串态：转义跳过下一字符（被跳过字符若为换行需补计行数）
    if (ch === '\\') {
      i += 1;
      if (content[i] === '\n') {
        line += 1;
      }
      continue;
    }
    if (
      (state === 'single' && ch === "'") ||
      (state === 'double' && ch === '"') ||
      (state === 'template' && ch === '`')
    ) {
      state = 'code';
    }
  }
  const mismatches = OPEN_BRACKETS.filter((b) => counts[b] !== 0);
  if (mismatches.length === 0 && firstProblemLine === 0) {
    return { checked: true, ok: true, source: 'heuristic', issues: [] };
  }
  const detail =
    mismatches.map((b) => `${b}×${counts[b]}`).join(' ') || '存在多余闭合括号';
  return {
    checked: true,
    ok: false,
    source: 'heuristic',
    issues: [{ line: firstProblemLine || line, message: `括号平衡异常（${detail}）` }],
  };
}

/** TS/JS 语法检查（编译器诊断层；typescript 加载失败时降级括号启发式） */
export async function guardScriptSyntax(
  content: string,
  fileName: string,
): Promise<EditSyntaxGuardResult> {
  try {
    const ts = await import('typescript');
    const result = ts.transpileModule(content, {
      fileName,
      reportDiagnostics: true,
      compilerOptions: {
        target: ts.ScriptTarget.ESNext,
        module: ts.ModuleKind.ESNext,
        jsx: ts.JsxEmit.Preserve,
      },
    });
    const issues = (result.diagnostics ?? [])
      .filter((diag) => diag.category === ts.DiagnosticCategory.Error)
      .slice(0, MAX_SYNTAX_ISSUES)
      .map((diag) => {
        const message = ts.flattenDiagnosticMessageText(diag.messageText, '\n');
        // info 行号定位：诊断带源文件与偏移时按偏移换算，缺省第 1 行
        let lineNo = 1;
        if (diag.file && typeof diag.start === 'number') {
          lineNo = diag.file.getText().slice(0, diag.start).split('\n').length;
        }
        return { line: lineNo, message: `TS 语法错误: ${message}` };
      });
    return { checked: true, ok: issues.length === 0, source: 'compiler', issues };
  } catch {
    return guardBracketBalance(content);
  }
}

/** 按扩展名分派的语法检查入口（.json 精确 / 脚本扩展编译器 / 其余不检查） */
export async function guardFileSyntax(
  relPath: string,
  content: string,
): Promise<EditSyntaxGuardResult> {
  const dot = relPath.lastIndexOf('.');
  const ext = dot >= 0 ? relPath.slice(dot).toLowerCase() : '';
  if (ext === '.json') {
    return guardJsonSyntax(content);
  }
  if (ext !== '' && SYNTAX_GUARD_EXTENSIONS.has(ext)) {
    return guardScriptSyntax(content, `source${ext}`);
  }
  return uncheckedResult;
}

/** 构建附加到成功返回文本的语法警告段（未检查或无问题时返回 null） */
export function buildSyntaxGuardNotice(
  relPath: string,
  result: EditSyntaxGuardResult,
): string | null {
  if (!result.checked || result.ok) {
    return null;
  }
  // info 启发式来源标注提示性前缀（区分确定性与疑似问题）
  const heuristicPrefix = result.source === 'heuristic' ? '(启发式) ' : '';
  const lines = result.issues
    .slice(0, MAX_SYNTAX_ISSUES)
    .map((issue) => `- line ${issue.line}: ${heuristicPrefix}${issue.message}`);
  return `[syntax errors detected after edit in ${relPath} — please self-fix in the next step]\n${lines.join('\n')}`;
}
