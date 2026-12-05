/**
 * commitCodePointCore — 提交消息/路径/ref 的码点安全文本核心（洋葱圈 Core 层）
 * ：所有下标按 Unicode 码点计数，代理对（emoji 等）不会被切成半个字符；
 * 空值、非整数、负值、start > end、越界均显式降级或返回结构化错误，不静默吞错。
 * 供提交信息生成、提交信息格式化、文件路径拼接与提交 id 展示复用。
 */

/** 码点操作失败原因码 */
export type CommitCodePointErrorCode =
  | 'non-integer-index'
  | 'negative-index'
  | 'start-after-end'
  | 'out-of-bounds';

/** 码点操作失败结果 */
export interface CommitCodePointError {
  /** 固定为 false，便于判别联合 */
  ok: false;
  /** 失败原因码 */
  code: CommitCodePointErrorCode;
  /** 人类可读说明 */
  message: string;
}

/** 码点操作成功结果 */
export interface CommitCodePointSuccess {
  /** 固定为 true，便于判别联合 */
  ok: true;
  /** 处理后的文本 */
  value: string;
}

/** 码点操作结果 */
export type CommitCodePointResult = CommitCodePointSuccess | CommitCodePointError;

/** 判定单个码元是否为高位代理项 */
function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

/** 判定单个码元是否为低位代理项 */
function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/** 构造码点操作失败结果 */
function codePointFailure(
  code: CommitCodePointErrorCode,
  message: string,
): CommitCodePointError {
  return { ok: false, code, message };
}

/**
 * 统计文本码点数（代理对按 1 个字符计）。
 * @param text 原始文本
 * @returns 码点数量
 */
export function countCommitCodePoints(text: string): number {
  return Array.from(text).length;
}

/**
 * 判断 UTF-16 码元下标是否落在码点边界（不切开代理对）。
 * @param text 原始文本
 * @param codeUnitIndex 待判断的码元下标
 * @returns 是否为合法码点边界；越界或非整数返回 false
 */
export function isCommitCodePointBoundary(text: string, codeUnitIndex: number): boolean {
  if (!Number.isInteger(codeUnitIndex) || codeUnitIndex < 0 || codeUnitIndex > text.length) {
    return false;
  }
  /** 边界两侧恰好是高位代理项与低位代理项时，说明切在代理对中间 */
  const splitPair =
    codeUnitIndex > 0 &&
    codeUnitIndex < text.length &&
    isHighSurrogate(text.charCodeAt(codeUnitIndex - 1)) &&
    isLowSurrogate(text.charCodeAt(codeUnitIndex));
  return !splitPair;
}

/** 码点切片输入 */
export interface CommitSliceInput {
  /** 原始文本 */
  text: string;
  /** 起始码点下标（包含） */
  start: number;
  /** 结束码点下标（不含） */
  end: number;
}

/**
 * 按码点区间切片（start 含、end 不含），拒绝负值与越界，避免产生半字符。
 * @param input 原始文本与码点区间
 * @returns 成功文本或结构化错误
 */
export function sliceCommitCodePoints(input: CommitSliceInput): CommitCodePointResult {
  const points = Array.from(input.text);
  if (!Number.isInteger(input.start) || !Number.isInteger(input.end)) {
    return codePointFailure('non-integer-index', '切片位置必须为整数码点下标。');
  }
  if (input.start < 0 || input.end < 0) {
    return codePointFailure('negative-index', '切片位置不能为负。');
  }
  if (input.start > input.end) {
    return codePointFailure('start-after-end', '切片起始位置不能大于结束位置。');
  }
  if (input.end > points.length) {
    return codePointFailure('out-of-bounds', '切片位置超出文本码点长度。');
  }
  return { ok: true, value: points.slice(input.start, input.end).join('') };
}

/** 码点截断输入 */
export interface CommitTruncateInput {
  /** 原始文本 */
  text: string;
  /** 最多保留的码点数 */
  maxCodePoints: number;
  /** 发生截断时追加的标记（不计入 maxCodePoints） */
  ellipsis?: string;
}

/**
 * 按码点上限截断，超出时追加标记且保证不产生半字符。
 * maxCodePoints 为 0 时保留空串；负数或非整数返回结构化错误。
 * @param input 原始文本、码点上限与可选标记
 * @returns 成功文本或结构化错误
 */
export function truncateCommitCodePoints(input: CommitTruncateInput): CommitCodePointResult {
  if (!Number.isInteger(input.maxCodePoints)) {
    return codePointFailure('non-integer-index', '截断上限必须为整数码点数。');
  }
  if (input.maxCodePoints < 0) {
    return codePointFailure('negative-index', '截断上限不能为负。');
  }
  const points = Array.from(input.text);
  if (points.length <= input.maxCodePoints) {
    return { ok: true, value: input.text };
  }
  const kept = points.slice(0, input.maxCodePoints).join('');
  return { ok: true, value: `${kept}${input.ellipsis ?? ''}` };
}

/**
 * 按码点上限截断，失败时抛出带原因码的明确错误。
 * @param input 原始文本、码点上限与可选标记
 * @returns 截断后的文本
 * @throws 码点上限非法时抛出 Error
 */
export function truncateCommitCodePointsOrThrow(input: CommitTruncateInput): string {
  const result = truncateCommitCodePoints(input);
  if (!result.ok) {
    throw new Error(`${result.message}（原因：${result.code}）`);
  }
  return result.value;
}

/** 文本拼接输入 */
export interface JoinCommitTextPartsInput {
  /** 待拼接片段；null/undefined/空串会被跳过 */
  parts: ReadonlyArray<string | null | undefined>;
  /** 片段之间的分隔符 */
  separator: string;
}

/**
 * 拼接提交消息/ref 片段：空值与空串显式跳过，保留非空片段原始顺序。
 * 片段本身可为任意 Unicode 文本，拼接不会改写片段内容。
 * @param input 片段列表与分隔符
 * @returns 拼接结果；全部为空时返回空串
 */
export function joinCommitTextParts(input: JoinCommitTextPartsInput): string {
  return input.parts
    .filter((part): part is string => typeof part === 'string' && part.length > 0)
    .join(input.separator);
}

/**
 * 拼接 git 文件路径：跳过空段并只在片段边界去除多余 `/`，不触碰片段内部字符。
 * 与既有 `folderPath/name` 语义一致，空目录段时直接返回文件名。
 * @param segments 路径片段；空片段会被跳过
 * @returns 规范化后的相对路径；全部为空时返回空串
 */
export function joinCommitPath(segments: ReadonlyArray<string | null | undefined>): string {
  const cleaned = segments.filter(
    (segment): segment is string => typeof segment === 'string' && segment.length > 0,
  );
  return cleaned
    .map((segment, index) => {
      let part = segment;
      if (index > 0) {
        part = part.replace(/^\/+/, '');
      }
      if (index < cleaned.length - 1) {
        part = part.replace(/\/+$/, '');
      }
      return part;
    })
    .filter((part) => part.length > 0)
    .join('/');
}

/**
 * 生成提交 id 短展示：按码点截断并处理空值。
 * @param ref 提交 id 或引用；空值返回占位文本
 * @param maxCodePoints 最多保留的码点数（默认 10）
 * @returns 可展示的短引用
 */
export function shortCommitRef(
  ref: string | null | undefined,
  maxCodePoints = 10,
): string {
  if (ref === null || ref === undefined || ref.length === 0) {
    return '(no commits yet)';
  }
  const result = truncateCommitCodePoints({ text: ref, maxCodePoints });
  return result.ok ? result.value : ref;
}
