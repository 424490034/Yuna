// info stdin 排水写单测：缓冲满后按序排队、drain 后继续、积压越界拒绝、释放后拒绝

import { PassThrough } from 'node:stream';

import { StdinDrainWriter } from '../stdinDrainWriter';

describe('StdinDrainWriter', () => {
  it('缓冲充足时直接写入且可读回', () => {
    const stream = new PassThrough();
    const writer = new StdinDrainWriter({ stream });
    expect(writer.write('alpha')).toBe(true);
    expect(writer.backlogByteCount()).toBe(0);
    const chunk = stream.read();
    expect(chunk?.toString('utf-8')).toBe('alpha');
    writer.dispose();
  });

  it('缓冲满后按序排队，drain 后恢复且顺序不变', async () => {
    // info 极小高水位制造背压
    const stream = new PassThrough({ highWaterMark: 1 });
    const writer = new StdinDrainWriter({ stream });
    const first = 'a'.repeat(64);
    const second = 'b'.repeat(32);
    const third = 'c'.repeat(16);
    // info 首次写入即使返回 false 也已被流接收（由流内部缓冲）
    expect(writer.write(first)).toBe(true);
    expect(writer.write(second)).toBe(true);
    expect(writer.write(third)).toBe(true);
    expect(writer.backlogByteCount()).toBe(second.length + third.length);
    const received: string[] = [];
    stream.on('data', (chunk: Buffer) => received.push(chunk.toString('utf-8')));
    stream.resume();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(received.join('')).toBe(`${first}${second}${third}`);
    expect(writer.backlogByteCount()).toBe(0);
    writer.dispose();
  });

  it('积压越界时拒绝写入并只通知一次溢出', () => {
    const stream = new PassThrough({ highWaterMark: 1 });
    let overflow = 0;
    const writer = new StdinDrainWriter({
      stream,
      maxBacklogBytes: 8,
      onOverflow: () => {
        overflow += 1;
      },
    });
    expect(writer.write('x'.repeat(64))).toBe(true);
    expect(writer.write('y'.repeat(6))).toBe(true);
    expect(writer.write('z'.repeat(6))).toBe(false);
    expect(writer.write('w'.repeat(6))).toBe(false);
    expect(overflow).toBe(1);
    writer.dispose();
  });

  it('流不可用或已释放时写入返回 false', () => {
    const writer = new StdinDrainWriter({ stream: null });
    expect(writer.write('x')).toBe(false);
    const stream = new PassThrough();
    const live = new StdinDrainWriter({ stream });
    live.dispose();
    expect(live.write('x')).toBe(false);
  });
});
