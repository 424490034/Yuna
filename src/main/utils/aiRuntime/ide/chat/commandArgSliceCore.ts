/**
 * 命令参数切片替换核心（纯逻辑）
 *
 * 口径：
 * - 所有位置统一按 Unicode 码点计数，代理对（emoji 等）按 1 个字符处理；
 * - 校验下标为整数且非负、start <= end、不越界、多区间互不重叠；
 * - 空替换即删除，start === end 即插入，切片替换保持原命令语义；
 * - 非法输入返回结构化错误，调用方需要时再抛出明确错误。
 */

/** 切片替换项：位置均按 Unicode 码点计数，end 不含 */
export interface CommandArgSliceEdit {
  /** 起始码点下标（包含） */
  start: number;
  /** 结束码点下标（不含） */
  end: number;
  /** 替换文本；空串表示删除 */
  text: string;
}

/** 切片替换失败原因码 */
export type CommandArgSliceErrorCode =
  | 'non-integer-index'
  | 'negative-index'
  | 'start-after-end'
  | 'out-of-bounds'
  | 'overlapping-ranges';

/** 切片替换结构化错误 */
export interface CommandArgSliceError {
  /** 固定为 false，便于判别联合 */
  ok: false;
  /** 失败原因码 */
  code: CommandArgSliceErrorCode;
  /** 人类可读说明 */
  message: string;
  /** 关联的编辑项下标；无法定位时为 -1 */
  editIndex: number;
}

/** 切片替换成功结果 */
export interface CommandArgSliceSuccess {
  /** 固定为 true，便于判别联合 */
  ok: true;
  /** 替换后的文本 */
  value: string;
}

/** 切片替换结果 */
export type CommandArgSliceResult = CommandArgSliceSuccess | CommandArgSliceError;

/** 判定单个码元是否为高位代理项 */
function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

/** 判定单个码元是否为低位代理项 */
function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/**
 * 统计文本码点数（代理对按 1 个字符计）。
 * @param text 原始文本
 * @returns 码点数量
 */
export function countCodePoints(text: string): number {
  return Array.from(text).length;
}

/**
 * 判断码元下标是否落在码点边界（不切开代理对）。
 * @param text 原始文本
 * @param codeUnitIndex UTF-16 码元下标
 * @returns 是否为合法码点边界
 */
export function isCodePointBoundary(text: string, codeUnitIndex: number): boolean {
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

/** 构造切片替换结构化错误 */
function sliceFailure(
  code: CommandArgSliceErrorCode,
  message: string,
  editIndex: number,
): CommandArgSliceError {
  return { ok: false, code, message, editIndex };
}

/** 单个切片项校验输入 */
interface SliceEditValidationInput {
  /** 文本码点总长度 */
  pointLength: number;
  /** 待校验的切片项 */
  edit: CommandArgSliceEdit;
  /** 切片项在原始输入中的下标 */
  editIndex: number;
  /** 已消费到的码点终点，用于重叠检测 */
  cursor: number;
}

/**
 * 校验单个切片项。
 * @param input 校验输入
 * @returns 结构化错误；合法时返回 null
 */
function validateSliceEdit(input: SliceEditValidationInput): CommandArgSliceError | null {
  const { pointLength, edit, editIndex, cursor } = input;
  if (!Number.isInteger(edit.start) || !Number.isInteger(edit.end)) {
    return sliceFailure('non-integer-index', '切片位置必须为整数码点下标。', editIndex);
  }
  if (edit.start < 0 || edit.end < 0) {
    return sliceFailure('negative-index', '切片位置不能为负。', editIndex);
  }
  if (edit.start > edit.end) {
    return sliceFailure('start-after-end', '切片起始位置不能大于结束位置。', editIndex);
  }
  if (edit.end > pointLength) {
    return sliceFailure('out-of-bounds', '切片位置超出文本码点长度。', editIndex);
  }
  if (edit.start < cursor) {
    return sliceFailure('overlapping-ranges', '切片区间不能相互重叠。', editIndex);
  }
  return null;
}

/** 按码点区间应用切片替换的输入 */
export interface ApplyCommandArgSlicesInput {
  /** 原文本 */
  text: string;
  /** 切片替换项（码点区间） */
  edits: readonly CommandArgSliceEdit[];
}

/**
 * 按码点区间应用切片替换。
 * 空替换即删除、start === end 即插入；多区间按起点排序后从后向前安全拼装。
 * @param input 原文本与切片替换项
 * @returns 成功文本或结构化错误
 */
export function applyCommandArgSlices(input: ApplyCommandArgSlicesInput): CommandArgSliceResult {
  /** 按码点拆分的文本片段，保证不会切开代理对 */
  const points = Array.from(input.text);
  /** 带原始下标的切片项，排序用于稳定报错定位 */
  const ordered = input.edits
    .map((edit, index) => ({ edit, index }))
    .sort((a, b) => a.edit.start - b.edit.start || a.edit.end - b.edit.end || a.index - b.index);

  /** 已消费到的码点终点，用于重叠检测 */
  let cursor = 0;
  for (const { edit, index } of ordered) {
    const failure = validateSliceEdit({
      pointLength: points.length,
      edit,
      editIndex: index,
      cursor,
    });
    if (failure) {
      return failure;
    }
    cursor = edit.end;
  }

  /** 按区间顺序拼装输出片段 */
  const chunks: string[] = [];
  /** 上一层已消费到的码点位置 */
  let last = 0;
  for (const { edit } of ordered) {
    chunks.push(points.slice(last, edit.start).join(''), edit.text);
    last = edit.end;
  }
  chunks.push(points.slice(last).join(''));
  return { ok: true, value: chunks.join('') };
}

/**
 * 应用切片替换，失败时抛出带原因码的明确错误。
 * @param input 原文本与切片替换项
 * @returns 替换后的文本
 * @throws 切片位置非法或区间重叠时抛出 Error
 */
export function applyCommandArgSlicesOrThrow(input: ApplyCommandArgSlicesInput): string {
  const result = applyCommandArgSlices(input);
  if (!result.ok) {
    throw new Error(`${result.message}（原因：${result.code}）`);
  }
  return result.value;
}
