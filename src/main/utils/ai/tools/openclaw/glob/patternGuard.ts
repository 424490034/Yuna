/** glob 模式最大长度 */
export const MAX_GLOB_PATTERN_LENGTH = 512;

/** glob 模式最大分组数量 */
export const MAX_GLOB_GROUP_COUNT = 32;

/** glob 模式最大分组嵌套深度 */
export const MAX_GLOB_GROUP_DEPTH = 6;

/** glob 模式最大择一分支数量 */
export const MAX_GLOB_ALTERNATION_COUNT = 64;

/** 不安全的 glob 模式错误 */
export class UnsafeGlobPatternError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeGlobPatternError';
  }
}

/**
 * 校验 glob 模式复杂度。
 * 拒绝超长、过多分组、过深嵌套或过多择一分支的模式，
 * 降低异常模式触发匹配器回溯放大的风险。
 * @param pattern glob 模式
 * @returns 无返回值，模式不安全时抛出错误
 */
export const assertSafeGlobPattern = (pattern: string): void => {
  if (typeof pattern !== 'string' || pattern.length === 0) {
    throw new UnsafeGlobPatternError('glob 模式不能为空');
  }
  if (pattern.length > MAX_GLOB_PATTERN_LENGTH) {
    throw new UnsafeGlobPatternError(
      `glob 模式长度超过 ${MAX_GLOB_PATTERN_LENGTH} 个字符`,
    );
  }

  let depth = 0;
  let maxDepth = 0;
  let groupCount = 0;
  let alternationCount = 0;
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    if (char === '\\') {
      index += 1;
      continue;
    }
    if (char === '(') {
      depth += 1;
      groupCount += 1;
      maxDepth = Math.max(maxDepth, depth);
      continue;
    }
    if (char === ')') {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (char === '|') {
      alternationCount += 1;
    }
  }

  if (groupCount > MAX_GLOB_GROUP_COUNT) {
    throw new UnsafeGlobPatternError(
      `glob 模式分组数量超过 ${MAX_GLOB_GROUP_COUNT}`,
    );
  }
  if (maxDepth > MAX_GLOB_GROUP_DEPTH) {
    throw new UnsafeGlobPatternError(
      `glob 模式嵌套深度超过 ${MAX_GLOB_GROUP_DEPTH}`,
    );
  }
  if (alternationCount > MAX_GLOB_ALTERNATION_COUNT) {
    throw new UnsafeGlobPatternError(
      `glob 模式择一分支数量超过 ${MAX_GLOB_ALTERNATION_COUNT}`,
    );
  }
};
