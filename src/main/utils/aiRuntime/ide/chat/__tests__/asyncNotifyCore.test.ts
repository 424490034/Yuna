// info 异步通知内核单测：行切分、批次合并、单批上限、额度耗尽与回填、结束/停止语义
import {
  compileNotifyPattern,
  NotifyLineSource,
  OutputNotifier,
  NOTIFY_BURST,
  NOTIFY_MAX_LINES,
  type NotifyBatch,
  type NotifyScheduler,
} from '../asyncNotifyCore';

/** 手动定时器：测试内显式推进批次合并窗口 */
function createManualScheduler(): {
  scheduler: NotifyScheduler;
  tick(): void;
  pending(): number;
} {
  let queue: Array<() => void> = [];
  return {
    scheduler: {
      schedule(run: () => void): { cancel(): void } {
        queue.push(run);
        return {
          cancel: () => {
            queue = queue.filter((item) => item !== run);
          },
        };
      },
    },
    tick(): void {
      const ready = queue;
      queue = [];
      for (const run of ready) {
        run();
      }
    },
    pending(): number {
      return queue.length;
    },
  };
}

describe('asyncNotifyCore 行源与批次', () => {
  it('行源按换行切分完整行，flush 交回未终止尾行', () => {
    const source = new NotifyLineSource();
    source.append('a\r\nb\rc');
    expect(source.read(false)).toEqual(['a', 'b']);
    source.append('\n');
    expect(source.read(false)).toEqual(['c']);
    source.append('tail');
    expect(source.read(false)).toEqual([]);
    expect(source.read(true)).toEqual(['tail']);
  });

  it('非法 notify 正则抛出带原因的异常', () => {
    expect(() => compileNotifyPattern('(')).toThrow(/Invalid notify regex/);
  });

  it('匹配行按合并窗口聚成一批并忽略空白行', () => {
    const manual = createManualScheduler();
    const source = new NotifyLineSource();
    const batches: NotifyBatch[] = [];
    const notifier = new OutputNotifier(
      compileNotifyPattern('ERROR|WARN'),
      source,
      (batch) => batches.push(batch),
      { scheduler: manual.scheduler, now: () => 0 },
    );
    source.append('ok\nERROR one\n   \nWARN two\n');
    notifier.poll();
    expect(manual.pending()).toBe(1);
    expect(batches).toEqual([]);
    manual.tick();
    expect(batches).toEqual([
      { lines: ['ERROR one', 'WARN two'], omitted: 0, stopped: false },
    ]);
  });

  it('单批最多保留上限行，其余只计数', () => {
    const manual = createManualScheduler();
    const source = new NotifyLineSource();
    const batches: NotifyBatch[] = [];
    const notifier = new OutputNotifier(
      compileNotifyPattern('ERROR'),
      source,
      (batch) => batches.push(batch),
      { scheduler: manual.scheduler, now: () => 0 },
    );
    for (let i = 0; i < NOTIFY_MAX_LINES + 7; i += 1) {
      source.append(`ERROR ${i}\n`);
    }
    notifier.poll();
    manual.tick();
    expect(batches[0].lines).toHaveLength(NOTIFY_MAX_LINES);
    expect(batches[0].omitted).toBe(7);
  });

  it('快速批次额度耗尽后最后一批标记 stopped，后续输出不再处理', () => {
    const manual = createManualScheduler();
    const source = new NotifyLineSource();
    const batches: NotifyBatch[] = [];
    const notifier = new OutputNotifier(
      compileNotifyPattern('ERROR'),
      source,
      (batch) => batches.push(batch),
      { scheduler: manual.scheduler, now: () => 0 },
    );
    for (let i = 0; i < NOTIFY_BURST; i += 1) {
      source.append(`ERROR ${i}\n`);
      notifier.poll();
      manual.tick();
    }
    expect(batches).toHaveLength(NOTIFY_BURST);
    expect(batches[NOTIFY_BURST - 1].stopped).toBe(true);
    source.append('ERROR late\n');
    notifier.poll();
    expect(manual.pending()).toBe(0);
    expect(batches).toHaveLength(NOTIFY_BURST);
  });

  it('额度随时间回填，跨窗口的批次不提前停止', () => {
    const manual = createManualScheduler();
    const source = new NotifyLineSource();
    const batches: NotifyBatch[] = [];
    let now = 0;
    const notifier = new OutputNotifier(
      compileNotifyPattern('ERROR'),
      source,
      (batch) => batches.push(batch),
      { scheduler: manual.scheduler, now: () => now },
    );
    // info 先用掉 29 个额度
    for (let i = 0; i < NOTIFY_BURST - 1; i += 1) {
      source.append(`ERROR ${i}\n`);
      notifier.poll();
      manual.tick();
    }
    // info 回填一个周期后两个批次仍可用：第 30 批非停止，第 31 批停止
    now = 20_000;
    source.append('ERROR thirty\n');
    notifier.poll();
    manual.tick();
    expect(batches[NOTIFY_BURST - 1].stopped).toBe(false);
    source.append('ERROR thirty-one\n');
    notifier.poll();
    manual.tick();
    expect(batches[NOTIFY_BURST].stopped).toBe(true);
  });

  it('finish 立即交出未发送命中行，stop 后忽略后续输出', () => {
    const manual = createManualScheduler();
    const source = new NotifyLineSource();
    const batches: NotifyBatch[] = [];
    const notifier = new OutputNotifier(
      compileNotifyPattern('ERROR'),
      source,
      (batch) => batches.push(batch),
      { scheduler: manual.scheduler, now: () => 0 },
    );
    source.append('ERROR tail-no-newline');
    notifier.poll();
    // info 未终止尾行不参与合并窗口，仅在 finish 时交出
    expect(manual.pending()).toBe(0);
    notifier.finish();
    expect(batches).toEqual([
      { lines: ['ERROR tail-no-newline'], omitted: 0, stopped: false },
    ]);
    source.append('ERROR after-stop\n');
    notifier.poll();
    expect(manual.pending()).toBe(0);
    expect(batches).toHaveLength(1);
  });

  it('skip 读取但不匹配，保留行边界后再 poll 可命中', () => {
    const manual = createManualScheduler();
    const source = new NotifyLineSource();
    const batches: NotifyBatch[] = [];
    const notifier = new OutputNotifier(
      compileNotifyPattern('ERROR'),
      source,
      (batch) => batches.push(batch),
      { scheduler: manual.scheduler, now: () => 0 },
    );
    source.append('ERROR skipped\n');
    notifier.skip();
    notifier.poll();
    expect(manual.pending()).toBe(0);
    source.append('ERROR matched\n');
    notifier.poll();
    manual.tick();
    expect(batches[0].lines).toEqual(['ERROR matched']);
  });
});
