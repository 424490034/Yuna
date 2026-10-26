/**
 * 模板标记重拼写识别与 Markdown 代码态跟踪
 *
 * 口径：
 * - 模板标记以全角竖线（U+FF5C）+ 下标符（U+2581）拼写；宿主转写退化后
 *   下标符写作 `_`、竖线部分缺失；至少保留一个全角竖线才算模板标记拼写，
 *   纯 ASCII 形态属于其他模板家族，按普通文本处理；
 * - 模型在正文引用的标记（Markdown 代码内）是"关于标记的文字"，不是标记：
 *   行内反引号片段只有闭合后才算代码，未闭合时先暂留、段落结束仍未闭合则按正文放行；
 *   围栏代码块（3 反引号以上）内的重拼写恒为正文。
 */

/** 模板标记重拼写匹配（全局复用，调用前重置 lastIndex） */
const SPELLING = /<(｜?)([A-Za-z]+(?:[▁_][A-Za-z]+)*)(｜?)>/gu;

/** 尾部仍可补全为标记拼写的片段 */
const SPELLING_PARTIAL = /^<｜?([A-Za-z▁_]*)(｜?)$/u;

/** 标记键（拼写无关，下标符归一为下划线） */
function spellingKey(name: string): string {
  return name.split('▁').join('_');
}

/** 标记注册表（键 → 规范拼写；Map 防原型键污染） */
export class TemplateTokenRegistry {
  private readonly byKey: ReadonlyMap<string, string>;
  /** 规范标记集合 */
  readonly canonical: readonly string[];
  /** 最长键长度（限定重拼写探测窗口） */
  readonly maxKeyLength: number;

  constructor(canonicalTokens: readonly string[]) {
    const entries: Array<[string, string]> = [];
    for (const token of canonicalTokens) {
      const name = /^<｜([A-Za-z]+(?:▁[A-Za-z]+)*)｜>$/u.exec(token)?.[1];
      if (name !== undefined) {
        entries.push([spellingKey(name), token]);
      }
    }
    this.byKey = new Map(entries);
    this.canonical = canonicalTokens;
    this.maxKeyLength = Math.max(
      ...[...this.byKey.keys()].map((key) => key.length),
      0,
    );
  }

  /** 按拼写解析规范标记（两侧竖线全缺视为普通尖括号文本） */
  resolve(match: RegExpExecArray): string | undefined {
    if (match[1]!.length === 0 && match[3]!.length === 0) {
      return undefined;
    }
    return this.byKey.get(spellingKey(match[2]!));
  }

  /** 尾部片段是否可能补全为已知标记 */
  hasKeyOrPrefix(key: string, hasCompleteSuffix: boolean): boolean {
    if (hasCompleteSuffix) {
      return this.byKey.has(key);
    }
    for (const known of this.byKey.keys()) {
      if (known.startsWith(key)) {
        return true;
      }
    }
    return false;
  }
}

/** 文本中找到的标记：规范拼写 + 实际书写形态 */
export interface TemplateTokenMatch {
  /** 规范拼写 */
  readonly token: string;
  /** 实际书写（重拼写时与 token 不同） */
  readonly raw: string;
  /** 起始下标 */
  readonly index: number;
}

/**
 * 在文本中自 from 起找最早的登记标记（规范拼写或重拼写）
 *
 * @param text 待扫描文本
 * @param registry 标记注册表
 * @param accepted 允许命中的规范标记集合
 * @param from 起始下标
 * @returns 命中信息（无命中返回 undefined）
 */
export function findTemplateToken(
  text: string,
  registry: TemplateTokenRegistry,
  accepted: ReadonlySet<string>,
  from = 0,
): TemplateTokenMatch | undefined {
  SPELLING.lastIndex = from;
  for (
    let match = SPELLING.exec(text);
    match;
    match = SPELLING.exec(text)
  ) {
    const token = registry.resolve(match);
    if (token !== undefined && accepted.has(token)) {
      return { token, raw: match[0], index: match.index };
    }
  }
  return undefined;
}

/** 尾部仍可补全为标记拼写的片段长度 */
export function templateTokenPartialLength(
  text: string,
  registry: TemplateTokenRegistry,
): number {
  const start = text.lastIndexOf('<');
  if (start === -1 || text.length - start >= registry.maxKeyLength + 4) {
    return 0;
  }
  const match = SPELLING_PARTIAL.exec(text.slice(start));
  if (!match) {
    return 0;
  }
  const viable = registry.hasKeyOrPrefix(
    spellingKey(match[1]!),
    match[2]!.length > 0,
  );
  return viable ? text.length - start : 0;
}

/** Markdown 代码态（fence 开启围栏的反引号数 / run 读取中的反引号连跑 / newline 上个非空字符前是否换行） */
export interface CodeState {
  readonly fence: number;
  readonly run: number;
  readonly newline: boolean;
}

/** 代码外初始态 */
export const CODE_OUTSIDE: CodeState = { fence: 0, run: 0, newline: false };

const BACKTICK = 0x60;
const LINE_FEED = 0x0a;

/** 完成的反引号连跑：开启代码，或与开启连跑等长时闭合 */
function settleRun(fence: number, run: number): number {
  if (run === 0) {
    return fence;
  }
  if (fence === 0) {
    return run;
  }
  return run === fence ? 0 : fence;
}

/**
 * 推进代码态
 *
 * @param state 当前代码态
 * @param text 新到达文本
 * @returns 推进后的代码态
 */
export function advanceCodeState(state: CodeState, text: string): CodeState {
  let { fence, run, newline } = state;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if (c === BACKTICK) {
      run += 1;
      newline = false;
      continue;
    }
    fence = settleRun(fence, run);
    run = 0;
    if (c === LINE_FEED) {
      // info 空行结束段落，同时结束段内遗留的行内片段
      if (newline && fence < 3) {
        fence = 0;
      }
      newline = true;
    } else if (!/\s/u.test(text[i]!)) {
      newline = false;
    }
  }
  return { fence, run, newline };
}

/**
 * 行内片段是否在段落结束前闭合（undefined 表示流上还定不了）
 *
 * @param text 片段之后的文本
 * @param fence 开启片段的反引号连跑长度
 * @param final 是否流末
 */
export function inlineSpanCloses(
  text: string,
  fence: number,
  final: boolean,
): boolean | undefined {
  let run = 0;
  let newline = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if (c === BACKTICK) {
      run += 1;
      newline = false;
      continue;
    }
    if (run === fence) {
      return true;
    }
    run = 0;
    if (c === LINE_FEED) {
      if (newline) {
        return false;
      }
      newline = true;
    } else if (!/\s/u.test(text[i]!)) {
      newline = false;
    }
  }
  if (!final) {
    return undefined;
  }
  return run === fence;
}
