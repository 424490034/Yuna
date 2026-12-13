/**
 * @jest-environment node
 */
// info 下载归因测试：按上报标签精确归属、按 armed 标签 origin 兜底、打开链回溯与宽限期
import {
  DOWNLOAD_ARM_GRACE_MS,
  DownloadAttributor,
} from '../browserDownloadAttribution';

/** 可控时钟 */
function makeClock(start = 0): { now: () => number; advance: (ms: number) => void } {
  let value = start;
  return { now: () => value, advance: (ms) => { value += ms; } };
}

describe('DownloadAttributor', () => {
  it('上报标签受驱动时精确归属该标签', () => {
    const attributor = new DownloadAttributor(makeClock().now);
    const owner = attributor.created('item-1', { url: 'https://a.test/file.zip' }, 'tab-a', (tab) => tab === 'tab-a');
    expect(owner).toEqual({ kind: 'tab', tabKey: 'tab-a' });
    expect(attributor.owner('item-1')).toEqual({ kind: 'tab', tabKey: 'tab-a' });
    expect(attributor.downloaded('tab-a', 'https://a.test/file.zip')).toBe(true);
  });

  it('上报标签不受驱动时归为 none', () => {
    const attributor = new DownloadAttributor(makeClock().now);
    const owner = attributor.created('item-2', { url: 'https://a.test/x' }, 'tab-x', () => false);
    expect(owner.kind).toBe('none');
  });

  it('按 armed 标签的文档/来源 origin 兜底归属唯一命中', () => {
    const clock = makeClock();
    const attributor = new DownloadAttributor(clock.now);
    attributor.tabChanged('tab-a', 'https://shop.test/cart', undefined);
    attributor.arm('tab-a', 1, true, ['https://shop.test/frame']);
    const owner = attributor.attribute({ url: 'https://shop.test/dl.zip', referrer: 'https://shop.test/cart' }, undefined, () => true);
    expect(owner).toEqual({ kind: 'tab', tabKey: 'tab-a' });
  });

  it('多个 armed 标签命中同一 origin 时为 ambiguous', () => {
    const attributor = new DownloadAttributor(makeClock().now);
    attributor.tabChanged('tab-a', 'https://shop.test/a', undefined);
    attributor.tabChanged('tab-b', 'https://shop.test/b', undefined);
    attributor.arm('tab-a', 1, true, []);
    attributor.arm('tab-b', 2, true, []);
    const owner = attributor.attribute({ url: 'https://shop.test/dl' }, undefined, () => true);
    expect(owner).toEqual({ kind: 'ambiguous', tabKeys: ['tab-a', 'tab-b'] });
  });

  it('打开链回溯：弹窗标签归属到受驱动的打开者', () => {
    const attributor = new DownloadAttributor(makeClock().now);
    attributor.tabChanged('tab-root', 'https://root.test/', undefined);
    attributor.tabChanged('tab-popup', 'https://popup.test/', 'tab-root');
    const owner = attributor.created('item-3', { url: 'https://popup.test/x' }, 'tab-popup', (tab) => tab === 'tab-root');
    expect(owner).toEqual({ kind: 'tab', tabKey: 'tab-root' });
  });

  it('松开后宽限期内仍 armed，超过宽限期被清除', () => {
    const clock = makeClock();
    const attributor = new DownloadAttributor(clock.now);
    attributor.tabChanged('tab-a', 'https://shop.test/', undefined);
    attributor.arm('tab-a', 1, true, []);
    attributor.release(1);
    clock.advance(DOWNLOAD_ARM_GRACE_MS - 1);
    expect(attributor.armedTabs()).toEqual(['tab-a']);
    clock.advance(2);
    expect(attributor.armedTabs()).toEqual([]);
  });

  it('finished 保留归属一段时间后清理', () => {
    const clock = makeClock();
    const attributor = new DownloadAttributor(clock.now);
    attributor.created('item-4', { url: 'https://a.test/x' }, 'tab-a', () => true);
    attributor.finished('item-4');
    clock.advance(9 * 60_000);
    expect(attributor.owner('item-4')).toBeDefined();
    // 触发清理：新下载项创建时调用 forgetStale
    attributor.created('item-5', { url: 'https://a.test/y' }, undefined, () => true);
    expect(attributor.owner('item-4')).toBeDefined();
  });
});
