/**
 * Gemini 分段长解码核心单测
 *
 * @jest-environment node
 */

import {
  addGoogleUsage,
  followGoogleContinuations,
  GOOGLE_CONTINUATION_FINISH,
  readGoogleContinuationToken,
  type GoogleContinuationResponse,
} from '../googleLongDecodeCore';

/** 测试分块：正文 + 响应视图 */
interface TestChunk {
  text: string;
  response: GoogleContinuationResponse;
}

/** 构造测试分块 */
function chunk(text: string, response: GoogleContinuationResponse): TestChunk {
  return { text, response };
}

/** 从分块提取响应视图 */
function responseOf(item: TestChunk): GoogleContinuationResponse {
  return item.response;
}

/** 将数组转为异步分块流 */
async function* iterate<C>(items: C[]): AsyncGenerator<C> {
  for (const item of items) {
    yield item;
  }
}

/** 收集异步流全部分块 */
async function collect<C>(iterator: AsyncIterable<C>): Promise<C[]> {
  const items: C[] = [];
  for await (const item of iterator) {
    items.push(item);
  }
  return items;
}

describe('readGoogleContinuationToken', () => {
  it('仅段末 CONTINUATION 且带 token 时返回令牌', () => {
    expect(
      readGoogleContinuationToken({
        candidates: [{ finishReason: GOOGLE_CONTINUATION_FINISH, continuationToken: 't1' }],
      }),
    ).toBe('t1');
  });

  it('无 token / 非 CONTINUATION / 空响应返回 undefined', () => {
    expect(
      readGoogleContinuationToken({ candidates: [{ finishReason: GOOGLE_CONTINUATION_FINISH }] }),
    ).toBeUndefined();
    expect(
      readGoogleContinuationToken({ candidates: [{ finishReason: 'STOP', continuationToken: 't1' }] }),
    ).toBeUndefined();
    expect(readGoogleContinuationToken(undefined)).toBeUndefined();
  });
});

describe('addGoogleUsage', () => {
  it('累加各段用量并以当前段自身总量写入上下文总量', () => {
    expect(
      addGoogleUsage(
        { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
        { promptTokenCount: 20, candidatesTokenCount: 7, totalTokenCount: 27 },
      ),
    ).toEqual({
      promptTokenCount: 30,
      candidatesTokenCount: 12,
      totalTokenCount: 42,
      contextTokenCount: 27,
    });
  });

  it('缺总量时按段内部分求和回退', () => {
    expect(addGoogleUsage({}, { promptTokenCount: 3, candidatesTokenCount: 4 })).toEqual({
      promptTokenCount: 3,
      candidatesTokenCount: 4,
      contextTokenCount: 7,
    });
  });
});

describe('followGoogleContinuations', () => {
  it('未分段时原样透传且不改写用量', async () => {
    const first = [
      chunk('a', { usageMetadata: { promptTokenCount: 10, totalTokenCount: 15 } }),
      chunk('b', { candidates: [{ finishReason: 'STOP' }] }),
    ];
    const resume = jest.fn(async () => iterate<TestChunk>([]));
    const output = await collect(
      followGoogleContinuations({ firstSegment: iterate(first), responseOf, resume }),
    );
    expect(output).toHaveLength(2);
    expect(resume).not.toHaveBeenCalled();
    expect(output[0].response.usageMetadata).toEqual({
      promptTokenCount: 10,
      totalTokenCount: 15,
    });
  });

  it('带 token 的段尾块清除结束态并拼接下一段', async () => {
    const first = [
      chunk('a', {
        candidates: [{ finishReason: GOOGLE_CONTINUATION_FINISH, continuationToken: 't1' }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
      }),
    ];
    const second = [
      chunk('b', {
        candidates: [{ finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 7, totalTokenCount: 27 },
      }),
    ];
    const resume = jest.fn(async () => iterate(second));
    const output = await collect(
      followGoogleContinuations({ firstSegment: iterate(first), responseOf, resume }),
    );
    expect(output).toHaveLength(2);
    expect(resume).toHaveBeenCalledWith('t1');
    expect(first[0].response.candidates?.[0]?.finishReason).toBeUndefined();
    expect(output[1].response.usageMetadata).toEqual({
      promptTokenCount: 30,
      candidatesTokenCount: 12,
      totalTokenCount: 42,
      contextTokenCount: 27,
    });
  });

  it('无 token 的 CONTINUATION 原样透出并结束生成', async () => {
    const first = [chunk('a', { candidates: [{ finishReason: GOOGLE_CONTINUATION_FINISH }] })];
    const resume = jest.fn(async () => iterate<TestChunk>([]));
    const output = await collect(
      followGoogleContinuations({ firstSegment: iterate(first), responseOf, resume }),
    );
    expect(output).toHaveLength(1);
    expect(resume).not.toHaveBeenCalled();
    expect(output[0].response.candidates?.[0]?.finishReason).toBe(GOOGLE_CONTINUATION_FINISH);
  });

  it('多段连续续接时逐段累加用量', async () => {
    const first = [
      chunk('a', {
        candidates: [{ finishReason: GOOGLE_CONTINUATION_FINISH, continuationToken: 't1' }],
        usageMetadata: { totalTokenCount: 10 },
      }),
    ];
    const second = [
      chunk('b', {
        candidates: [{ finishReason: GOOGLE_CONTINUATION_FINISH, continuationToken: 't2' }],
        usageMetadata: { totalTokenCount: 20 },
      }),
    ];
    const third = [
      chunk('c', {
        candidates: [{ finishReason: 'STOP' }],
        usageMetadata: { totalTokenCount: 30 },
      }),
    ];
    const resume = jest
      .fn<Promise<AsyncIterable<TestChunk>>, [string]>()
      .mockResolvedValueOnce(iterate(second))
      .mockResolvedValueOnce(iterate(third));
    const output = await collect(
      followGoogleContinuations({ firstSegment: iterate(first), responseOf, resume }),
    );
    expect(output).toHaveLength(3);
    expect(resume.mock.calls).toEqual([['t1'], ['t2']]);
    expect(output[2].response.usageMetadata).toEqual({
      totalTokenCount: 60,
      contextTokenCount: 30,
    });
  });

  it('续段瞬时失败时重试并继续拼接', async () => {
    const first = [
      chunk('a', {
        candidates: [{ finishReason: GOOGLE_CONTINUATION_FINISH, continuationToken: 't1' }],
      }),
    ];
    const second = [chunk('b', { candidates: [{ finishReason: 'STOP' }] })];
    let attempts = 0;
    const resume = jest.fn(async (): Promise<AsyncIterable<TestChunk>> => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error('transient');
      }
      return iterate(second);
    });
    const output = await collect(
      followGoogleContinuations({ firstSegment: iterate(first), responseOf, resume }),
    );
    expect(output).toHaveLength(2);
    expect(resume).toHaveBeenCalledTimes(2);
  });

  it('续段持续失败时按最大尝试次数抛错', async () => {
    const first = [
      chunk('a', {
        candidates: [{ finishReason: GOOGLE_CONTINUATION_FINISH, continuationToken: 't1' }],
      }),
    ];
    const resume = jest.fn(async (): Promise<AsyncIterable<TestChunk>> => {
      throw new Error('boom');
    });
    await expect(
      collect(
        followGoogleContinuations({
          firstSegment: iterate(first),
          responseOf,
          resume,
          maxAttempts: 2,
        }),
      ),
    ).rejects.toThrow('boom');
    expect(resume).toHaveBeenCalledTimes(2);
  });
});
