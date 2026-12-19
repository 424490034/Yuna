/**
 * @jest-environment jsdom
 */
/**
 * dshGatewayJournalStream 用例：开场快照发布、活尾按序追加、分页 prepend。
 */
import {
  DshRemoteJournalStream,
  type DshRemoteJournalChange,
  type DshRemoteJournalFrame,
  type DshRemoteJournalStreamOptions,
  type DshRemoteStreamFactory,
  type DshRemoteStreamOptions,
} from '../dshGatewayJournalStream';

/** 测试条目 */
interface TestEntry {
  readonly id: number;
}

/** 测试页（条目 id 列表） */
type TestPage = number[];

/** 帧类型 */
type TestFrame = DshRemoteJournalFrame<TestEntry, number, TestPage>;

/** 发布变更 */
type TestChange = DshRemoteJournalChange<TestPage, TestEntry>;

/** 构造远程工厂：按给定帧序列产出单一物理代际 */
function remoteOf(frames: readonly TestFrame[]): { remote: DshRemoteStreamFactory; disposed: () => boolean } {
  let disposed = false;
  const signal = new AbortController();
  const remote: DshRemoteStreamFactory = {
    $stream<Item>(_options: DshRemoteStreamOptions<Item>) {
      return {
        get signal(): AbortSignal {
          return signal.signal;
        },
        restart(): void {
          // 单代际测试无需重启
        },
        async dispose(): Promise<void> {
          disposed = true;
          signal.abort();
        },
        async *[Symbol.asyncIterator]() {
          for (const frame of frames) {
            yield { generation: 1, value: frame as unknown as Item, signal: signal.signal, accept: () => undefined };
          }
        },
      };
    },
  };
  return { remote, disposed: () => disposed };
}

/** 等待后台消费循环推进 */
async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

/** 构造日志流选项 */
function optionsOf(changes: TestChange[]): DshRemoteJournalStreamOptions<TestPage, TestEntry, number, string> {
  return {
    name: 'test-journal',
    emptyCursor: -1,
    entries: (page) => page.map((id) => ({ id })),
    hasMore: (page) => page.length > 0 && page[0] === 0,
    first: (entry) => entry.id,
    last: (entry) => entry.id,
    compare: (left, right) => left - right,
    follows: (left, right) => right === left + 1,
    publish: (change) => changes.push(change as TestChange),
    failed: () => undefined,
  };
}

/** 测试用日志流（follow 未使用：远程工厂直接产出帧） */
class TestJournalStream extends DshRemoteJournalStream<TestPage, TestEntry, number, string> {
  constructor(
    remote: DshRemoteStreamFactory,
    options: DshRemoteJournalStreamOptions<TestPage, TestEntry, number, string>,
    private readonly pages: Record<string, TestPage>,
  ) {
    super(remote, options);
  }

  protected async *follow(_request: string, _signal: AbortSignal): AsyncIterable<TestFrame> {
    // 测试由 remoteOf 直接产出帧
  }

  protected async readPage(request: string): Promise<TestPage> {
    return this.pages[request] ?? [];
  }

  protected repairRequest(initial: string): string {
    return initial;
  }
}

describe('DshRemoteJournalStream', () => {
  it('开场发布替换窗口，随后按序追加活尾条目', async () => {
    const changes: TestChange[] = [];
    const { remote, disposed } = remoteOf([
      { type: 'opened', cursor: 1, page: [1] },
      { type: 'entry', entry: { id: 2 } },
      { type: 'entry', entry: { id: 3 } },
    ]);
    const journal = new TestJournalStream(remote, optionsOf(changes), {});
    await journal.open('tail');
    await flush();
    expect(changes).toEqual([
      { type: 'replace', page: [1], entries: [{ id: 1 }], hasMore: false },
      { type: 'append', entry: { id: 2 } },
      { type: 'append', entry: { id: 3 } },
    ]);
    await journal.dispose();
    expect(disposed()).toBe(true);
  });

  it('prepend 读取更早一页并发布 prepend 变更', async () => {
    const changes: TestChange[] = [];
    const { remote } = remoteOf([{ type: 'opened', cursor: 2, page: [2] }]);
    const pages = { older: [0, 1] };
    const journal = new TestJournalStream(remote, optionsOf(changes), pages);
    await journal.open('tail');
    await flush();
    await journal.prepend('older');
    expect(changes.at(-1)).toEqual({
      type: 'prepend',
      page: [0, 1],
      entries: [{ id: 0 }, { id: 1 }],
      hasMore: true,
    });
    await journal.dispose();
  });
});
