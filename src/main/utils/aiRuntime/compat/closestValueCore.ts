/**
 * closestValueCore — 词表值的保守纠偏（纯函数，无 IO）
 *
 * 匹配顺序：别名精确（归一后）→ 大小写/标点归一一致 → 唯一缩写 → 唯一值在 <=2 编辑距离内。
 * 未命中或并列返回 undefined。
 */

/** 比较键：仅保留小写字母与数字（`vLLM`/`llama_cpp` → `vllm`/`llamacpp`） */
function spelling(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Levenshtein 距离；一旦任一行全部超过 limit 即提前返回 limit+1 */
function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) {
    return limit + 1;
  }
  // 上一行动态规划结果
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current: number[] = [i];
    // 当前行最小值，用于提前剪枝
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const distance = Math.min(
        (previous[j] ?? 0) + 1,
        (current[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost,
      );
      current.push(distance);
      if (distance < rowMin) {
        rowMin = distance;
      }
    }
    if (rowMin > limit) {
      return limit + 1;
    }
    previous = current;
  }
  return previous[b.length] ?? limit + 1;
}

/**
 * 词表中的保守纠偏：`value` 最可能表示的值，否则 undefined。
 * aliases 把别名映射到词表值（如 aphrodite → vllm）。
 */
export function closestValue(
  value: string,
  vocabulary: readonly string[],
  aliases: Readonly<Record<string, string>> = {},
): string | undefined {
  const wanted = spelling(value);
  if (wanted.length === 0) {
    return undefined;
  }
  // 1) 别名精确（归一后）命中
  for (const alias in aliases) {
    if (spelling(alias) === wanted) {
      return aliases[alias];
    }
  }
  // 2) 大小写/标点归一后与词表一致
  const respelled = vocabulary.find((candidate) => spelling(candidate) === wanted);
  if (respelled !== undefined) {
    return respelled;
  }
  // 3) 唯一缩写（输入 >=3 字符且只匹配唯一词表值）
  if (wanted.length >= 3) {
    const abbreviated = vocabulary.filter((candidate) =>
      spelling(candidate).startsWith(wanted),
    );
    if (abbreviated.length === 1) {
      return abbreviated[0];
    }
  }
  // 4) 唯一值在 <=2 编辑距离内（输入 <4 字符时不启用）
  if (wanted.length < 4) {
    return undefined;
  }
  const limit = 2;
  // 当前最优值
  let best: string | undefined;
  // 当前最优距离
  let bestDistance = limit + 1;
  // 是否存在并列最优
  let tied = false;
  for (const candidate of vocabulary) {
    const distance = editDistance(wanted, spelling(candidate), limit);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
      tied = false;
    } else if (distance === bestDistance) {
      tied = true;
    }
  }
  return tied ? undefined : best;
}
