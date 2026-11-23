// info 嵌入批处理工具：按 token 预算分批 + 有界并发执行
// info 用于索引阶段把大量分块合并成少量嵌入请求，降低往返次数与单请求体积

// info 单批 token 预算与条数上限
export interface EmbeddingBatchOptions {
  maxBatchTokens: number;
  maxBatchItems: number;
}

// info 单个中文字符的 token 预估权重（与分块估算口径接近）
const CJK_TOKEN_WEIGHT = 1.5;

// info 非中文字符的 token 预估权重（约 4 字符 1 token）
const OTHER_TOKEN_WEIGHT = 0.25;

// info 中文字符正则
const CJK_CHAR_REGEX = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g;

// info 预估文本 token 数：中文按 1.5、其余按 0.25 加权后向上取整
export function estimateEmbeddingTokens(text: string): number {
  // info 统计中文字符数量
  const cjkCount = text.match(CJK_CHAR_REGEX)?.length ?? 0;
  // info 统计非中文字符数量
  const otherCount = Math.max(0, text.length - cjkCount);
  // info 加权求和并至少返回 1，避免空串产生 0 预算导致批失效
  return Math.max(1, Math.ceil(cjkCount * CJK_TOKEN_WEIGHT + otherCount * OTHER_TOKEN_WEIGHT));
}

// info 按 token 预算与条数上限把文本索引切分成批次
// info 单条文本自身超预算时独占一批，避免无限拆分破坏分块语义
export function planEmbeddingBatches(
  texts: readonly string[],
  options: EmbeddingBatchOptions,
): number[][] {
  // info 累计 token 上限（防御非法配置）
  const maxBatchTokens = Math.max(1, Math.floor(options.maxBatchTokens));
  // info 单批条数上限（防御非法配置）
  const maxBatchItems = Math.max(1, Math.floor(options.maxBatchItems));

  // info 产出批次（每批存文本索引）
  const batches: number[][] = [];
  // info 当前批索引集合
  let current: number[] = [];
  // info 当前批累计 token
  let currentTokens = 0;

  for (let index = 0; index < texts.length; index++) {
    // info 当前文本的预估 token（至少 1）
    const tokenCount = estimateEmbeddingTokens(texts[index]);
    // info 加入后会超出 token 预算
    const exceedsTokens = current.length > 0 && currentTokens + tokenCount > maxBatchTokens;
    // info 当前批已达条数上限
    const exceedsItems = current.length >= maxBatchItems;

    if (exceedsTokens || exceedsItems) {
      batches.push(current);
      current = [];
      currentTokens = 0;
    }

    current.push(index);
    currentTokens += tokenCount;
  }

  if (current.length > 0) {
    batches.push(current);
  }

  return batches;
}

// info 有界并发执行：最多 concurrency 个 worker 同时消费 items
// info worker 抛出的异常会向上传递，由调用方决定容错粒度
export async function runWithConcurrency<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  // info 并发度至少为 1
  const limit = Math.max(1, Math.floor(concurrency));
  // info 共享游标，避免提前切片复制
  let cursor = 0;

  // info 启动与并发度一致的 worker 池
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      // info 领取下一个任务索引并推进游标
      const index = cursor;
      cursor += 1;
      await worker(items[index]);
    }
  });

  await Promise.all(workers);
}
