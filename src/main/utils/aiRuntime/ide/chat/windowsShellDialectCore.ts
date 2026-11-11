/**
 * windowsShellDialectCore — Windows 命令方言判定纯核心。
 *
 * Windows 上 `find` / `sort` / `timeout` / `whoami` 同时存在 GNU 版与 cmd 内建版：
 * GNU 版把 `/X` 当作 MSYS 盘符路径（`find /c` 会遍历整个 C: 盘），cmd 版把 `/X`
 * 当作开关。命令行按「标记」归属方言，决定交给 Git Bash 还是 cmd.exe：
 * - GNU 标记：`-x` / `--x` 选项、`(`、`)`、`!` 表达式；
 * - cmd 标记：程序自身的 `/X` 开关（可出现在任意位置）。
 *
 * 任意 GNU 标记即判为 GNU；否则存在 cmd 开关且操作数不超过程序上限才判为 cmd；
 * 两侧都无标记时保持 GNU（交给 bash）。操作数超出上限说明该 cmd 开关只是被别的
 * 程序当作参数（如 `timeout 5 sort /t x`），仍判 GNU。
 */

/** Windows 命令方言：gnu 交给 Git Bash，cmd 交给 cmd.exe */
export type WindowsShellDialect = 'gnu' | 'cmd';

/** 单个 cmd 开关定义 */
interface WindowsProgramSwitch {
  /** 开关全名（不含前导 `/`） */
  name: string;
  /** 可接受的最短前缀长度 */
  min: number;
  /** 是否占用下一个 token 作为取值 */
  value: boolean;
}

/** 一个被同名的 Windows 程序遮蔽的命令语法表 */
interface WindowsProgramRule {
  /** 程序名（小写） */
  name: string;
  /** 该程序接受的 cmd 开关 */
  switches: readonly WindowsProgramSwitch[];
  /** 是否接受 `/+n` 形式的列号开关 */
  column: boolean;
  /** 最多接受的操作数；null 表示不限 */
  mostOperands: number | null;
}

/** 定义开关（不取值） */
function flag(name: string, min: number): WindowsProgramSwitch {
  return { name, min, value: false };
}

/** 定义开关（取值） */
function valued(name: string, min: number): WindowsProgramSwitch {
  return { name, min, value: true };
}

/** 同名 Windows 程序的 cmd 语法表 */
const WINDOWS_PROGRAM_RULES: readonly WindowsProgramRule[] = [
  {
    name: 'find',
    switches: [flag('V', 1), flag('C', 1), flag('N', 1), flag('I', 1), flag('OFFLINE', 3)],
    column: false,
    mostOperands: null,
  },
  {
    name: 'sort',
    switches: [
      flag('REVERSE', 1),
      valued('LOCALE', 1),
      valued('MEMORY', 1),
      valued('RECORD_MAXIMUM', 3),
      valued('TEMPORARY', 1),
      valued('OUTPUT', 1),
    ],
    column: true,
    mostOperands: 1,
  },
  {
    name: 'timeout',
    switches: [valued('T', 1), flag('NOBREAK', 7)],
    column: false,
    mostOperands: 1,
  },
  {
    name: 'whoami',
    switches: [
      flag('UPN', 3),
      flag('FQDN', 4),
      flag('USER', 4),
      flag('GROUPS', 6),
      flag('CLAIMS', 6),
      flag('PRIV', 4),
      flag('LOGONID', 7),
      flag('ALL', 3),
      valued('FO', 2),
      flag('NH', 2),
    ],
    column: false,
    mostOperands: 0,
  },
];

/**
 * 把命令行拆成 token（保留引号内的整体，去掉引号本身）。
 * 引号内的空串仍算一个 token，与真实 shell 的参数计数一致。
 * @param commandLine 原始命令行
 */
function tokenizeCommandLine(commandLine: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let hasToken = false;
  let quote: '"' | "'" | null = null;
  for (const ch of commandLine) {
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      hasToken = true;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      hasToken = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push(current);
      }
      current = '';
      hasToken = false;
      continue;
    }
    current += ch;
    hasToken = true;
  }
  if (hasToken) {
    tokens.push(current);
  }
  return tokens;
}

/**
 * 取程序名：去目录前缀与 `.exe` 后缀后转小写。
 * @param token 命令行首 token
 */
function normalizeProgramName(token: string): string {
  const slash = Math.max(token.lastIndexOf('/'), token.lastIndexOf('\\'));
  const base = slash >= 0 ? token.slice(slash + 1) : token;
  return base.toLowerCase().replace(/\.exe$/, '');
}

/** 开关匹配结果 */
interface SwitchMatch {
  /** 是否命中开关 */
  matched: boolean;
  /** 命中时是否占用下一个 token */
  takesValue: boolean;
}

/** 未命中开关 */
const NO_SWITCH: SwitchMatch = { matched: false, takesValue: false };

/**
 * 判定单个 token 是否是程序 `rule` 的开关（`/C`、`/NOBREAK`、`/?`、`sort /+3`）。
 * @param rule 程序语法表
 * @param token 待判定 token
 */
function matchProgramSwitch(rule: WindowsProgramRule, token: string): SwitchMatch {
  if (!token.startsWith('/')) {
    return NO_SWITCH;
  }
  const body = token.slice(1);
  if (body === '?') {
    return { matched: true, takesValue: false };
  }
  if (body.startsWith('+')) {
    const column = body.slice(1);
    return rule.column && column.length > 0 && /^\d+$/.test(column)
      ? { matched: true, takesValue: false }
      : NO_SWITCH;
  }
  for (const item of rule.switches) {
    if (
      body.length >= item.min &&
      body.length <= item.name.length &&
      item.name.slice(0, body.length).toLowerCase() === body.toLowerCase()
    ) {
      return { matched: true, takesValue: item.value };
    }
  }
  return NO_SWITCH;
}

/**
 * GNU 选项或表达式标记：`-x`、`--x`、`(`、`)`、`!`。
 * @param token 待判定 token
 */
function isGnuMarker(token: string): boolean {
  return (token.length > 1 && token.startsWith('-')) || token === '(' || token === ')' || token === '!';
}

/**
 * 按标记判定参数是否写给了被遮蔽的 Windows 程序（cmd 语法）。
 * @param rule 程序语法表
 * @param args 程序名之后的 token
 */
function speaksProgramSwitches(rule: WindowsProgramRule, args: readonly string[]): boolean {
  let switches = 0;
  let operands = 0;
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index] as string;
    const match = matchProgramSwitch(rule, token);
    if (match.matched) {
      switches += 1;
      if (match.takesValue) {
        index += 1;
      }
      continue;
    }
    if (isGnuMarker(token)) {
      return false;
    }
    operands += 1;
  }
  return switches > 0 && (rule.mostOperands === null || operands <= rule.mostOperands);
}

/**
 * 判定一条命令行属于 GNU/MSYS 方言还是 cmd 方言。
 * 非 win32 平台固定返回 gnu（交给 bash）。
 * @param commandLine 命令行文本
 * @param platform 目标平台（默认当前进程平台，便于测试注入）
 */
export function resolveWindowsShellDialect(
  commandLine: string,
  platform: NodeJS.Platform = process.platform,
): WindowsShellDialect {
  if (platform !== 'win32') {
    return 'gnu';
  }
  const tokens = tokenizeCommandLine(commandLine);
  const programName = tokens.length > 0 ? normalizeProgramName(tokens[0] as string) : '';
  const rule = WINDOWS_PROGRAM_RULES.find((item) => item.name === programName);
  if (!rule) {
    return 'gnu';
  }
  return speaksProgramSwitches(rule, tokens.slice(1)) ? 'cmd' : 'gnu';
}
