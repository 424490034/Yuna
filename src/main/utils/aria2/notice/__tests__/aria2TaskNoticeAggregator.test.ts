import { Aria2TaskNoticeAggregator } from '../aria2TaskNoticeAggregator';
import type { PetDownloadNoticePayload } from '../../../petDesktop/petIdeEventBridge';

/** 提取通知列表 */
type Notice = Omit<PetDownloadNoticePayload, 'type'>;

describe('Aria2TaskNoticeAggregator', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('单个任务完成时发送完成通知', () => {
    const emit = jest.fn<void, [Notice]>();
    const aggregator = new Aria2TaskNoticeAggregator(emit, 100);

    aggregator.push({ ok: true, name: 'demo.bin', error: '' });
    jest.advanceTimersByTime(100);

    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0][0]).toMatchObject({
      kind: 'task',
      ok: true,
      title: '下载完成',
      body: 'demo.bin',
    });
    aggregator.stop();
  });

  it('窗口内多个成功任务合并为一条', () => {
    const emit = jest.fn<void, [Notice]>();
    const aggregator = new Aria2TaskNoticeAggregator(emit, 100);

    aggregator.push({ ok: true, name: 'a.bin', error: '' });
    aggregator.push({ ok: true, name: 'b.bin', error: '' });
    jest.advanceTimersByTime(100);

    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0][0]).toMatchObject({
      kind: 'task',
      ok: true,
      title: '2 个任务已完成',
    });
    expect(emit.mock.calls[0][0].body).toContain('a.bin');
    expect(emit.mock.calls[0][0].body).toContain('b.bin');
    aggregator.stop();
  });

  it('成功与失败混合时保留失败语义', () => {
    const emit = jest.fn<void, [Notice]>();
    const aggregator = new Aria2TaskNoticeAggregator(emit, 100);

    aggregator.push({ ok: true, name: 'ok.bin', error: '' });
    aggregator.push({ ok: false, name: 'bad.bin', error: '网络错误' });
    jest.advanceTimersByTime(100);

    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0][0]).toMatchObject({
      kind: 'task',
      ok: false,
      title: '下载任务结果',
    });
    expect(emit.mock.calls[0][0].body).toContain('网络错误');
    aggregator.stop();
  });

  it('stop 后丢弃未发送事件', () => {
    const emit = jest.fn<void, [Notice]>();
    const aggregator = new Aria2TaskNoticeAggregator(emit, 100);

    aggregator.push({ ok: true, name: 'demo.bin', error: '' });
    aggregator.stop();
    jest.advanceTimersByTime(100);

    expect(emit).not.toHaveBeenCalled();
  });
});
