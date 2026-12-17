/**
 * @jest-environment jsdom
 */
/**
 * combo 分片用例：官方 MAX_COMBO_URL_BYTES 分区语义的宿主条目化等价。
 */
import { MAX_COMBO_URL_BYTES, partitionComboItems, splitComboScript } from '../usePluginClientSlots';

/** 构造指定长度的安装目录串（控制 base64url 编码后体积） */
function makeItem(index: number, installDirPad: number): { key: string; installDir: string; path: string } {
  return {
    key: `pkg-${index}`,
    installDir: `D:/plugins/${'x'.repeat(installDirPad)}/pkg-${index}`,
    path: 'lib/client.js',
  };
}

describe('partitionComboItems', () => {
  it('小体积条目合为单片', () => {
    const items = [makeItem(1, 4), makeItem(2, 4), makeItem(3, 4)];
    const batches = partitionComboItems(items);
    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(3);
  });

  it('超预算按贪心切多片，保持原序', () => {
    // info 每条 installDir 约 700 字符 → JSON+base64url 后单条约 1.1KB，4 条必超 3KB
    const items = [makeItem(1, 700), makeItem(2, 700), makeItem(3, 700), makeItem(4, 700)];
    const batches = partitionComboItems(items);
    expect(batches.length).toBeGreaterThan(1);
    const flat = batches.flat().map((item) => item.key);
    expect(flat).toEqual(['pkg-1', 'pkg-2', 'pkg-3', 'pkg-4']);
  });

  it('单片 URL 编码后不超过 3KB 预算', () => {
    const items = Array.from({ length: 12 }, (_, i) => makeItem(i + 1, 700));
    for (const batch of partitionComboItems(items)) {
      const json = JSON.stringify(batch.map(({ key, installDir, path }) => ({ key, installDir, path })));
      const bytes = new TextEncoder().encode(json);
      let binary = '';
      for (const byte of bytes) {
        binary += String.fromCharCode(byte);
      }
      const url = `/ide/plugin/combo?items=${btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
      expect(url.length).toBeLessThanOrEqual(MAX_COMBO_URL_BYTES);
    }
  });

  it('空清单返回空分片', () => {
    expect(partitionComboItems([])).toEqual([]);
  });

  it('条目带 rev 时透传到分片（端点按 rev 校验内容寻址）', () => {
    const items = [
      { key: 'pkg-a', installDir: 'D:/plugins/a', path: 'lib/client.js', rev: '0123456789ab' },
      { key: 'pkg-b', installDir: 'D:/plugins/b', path: 'lib/client.js' },
    ];
    const batches = partitionComboItems(items);
    expect(batches).toHaveLength(1);
    expect(batches[0]?.[0]?.rev).toBe('0123456789ab');
    expect(batches[0]?.[1]?.rev).toBeUndefined();
  });
});

describe('splitComboScript', () => {
  it('按节头把组合脚本还原为各入口自己的源码', () => {
    const script = [
      '//# sourceURL=dsh-connect-trae@0123456789ab',
      'export const slots = { a: 1 };',
      '//# sourceURL=video-downloader@fedcba987654',
      'export const slots = { b: 2 };',
    ].join('\n');
    const sections = splitComboScript(script);
    expect([...sections.keys()]).toEqual(['dsh-connect-trae', 'video-downloader']);
    expect(sections.get('dsh-connect-trae')).toBe('export const slots = { a: 1 };');
    expect(sections.get('video-downloader')).toBe('export const slots = { b: 2 };');
  });

  it('无节头时返回空表（调用方回退单文件端点）', () => {
    expect(splitComboScript('export const slots = {};').size).toBe(0);
  });

  it('节头缺 rev 时仍按入口键切分', () => {
    const sections = splitComboScript('//# sourceURL=pkg-a\nconsole.log(1);');
    expect(sections.get('pkg-a')).toBe('console.log(1);');
  });
});
