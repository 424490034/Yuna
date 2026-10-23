/**
 * 系统朗读宿主单测（串行、优先级、中断、错误隔离）
 *
 * @jest-environment node
 */

import { createSystemTtsHost } from '../systemTtsHost';

describe('systemTtsHost', () => {
  it('多段朗读严格串行', async () => {
    const log: string[] = [];
    let active = 0;
    const host = createSystemTtsHost(async (text) => {
      active += 1;
      expect(active).toBe(1);
      log.push(`start:${text}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      log.push(`end:${text}`);
      active -= 1;
    });
    await Promise.all([host.speak('第一段'), host.speak('第二段')]);
    expect(log).toEqual(['start:第一段', 'end:第一段', 'start:第二段', 'end:第二段']);
  });

  it('空文本不入队', async () => {
    const runner = jest.fn().mockResolvedValue(undefined);
    const host = createSystemTtsHost(runner);
    await host.speak('   ');
    expect(runner).not.toHaveBeenCalled();
  });

  it('中断清空待播并结算等待者', async () => {
    const runner = jest.fn().mockImplementation(
      () => new Promise<void>((resolve) => setTimeout(resolve, 20)),
    );
    const host = createSystemTtsHost(runner);
    const first = host.speak('正在播');
    const second = host.speak('排队中');
    host.stop();
    await Promise.all([first, second]);
    expect(host.queue.pending()).toHaveLength(0);
  });

  it('单段失败不阻断后续片段', async () => {
    const runner = jest
      .fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(undefined);
    const host = createSystemTtsHost(runner);
    await host.speak('会失败');
    await host.speak('应成功');
    expect(runner).toHaveBeenCalledTimes(2);
    expect(host.queue.playedCount).toBe(2);
  });
});
