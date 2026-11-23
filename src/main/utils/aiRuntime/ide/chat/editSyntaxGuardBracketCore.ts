/**
 * editSyntaxGuardBracketCore — 语法守卫的公共类型与括号平衡启发式降级
 * 供大文件、TypeScript 不可用场景提供轻量兜底，不依赖编译器模块。
 */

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
  let state: 'code' | 'line-comment' | 'block-comment' | 'single' | 'double' | 'template' = 'code';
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
  const detail = mismatches.map((b) => `${b}×${counts[b]}`).join(' ') || '存在多余闭合括号';
  return {
    checked: true,
    ok: false,
    source: 'heuristic',
    issues: [{ line: firstProblemLine || line, message: `括号平衡异常（${detail}）` }],
  };
}
