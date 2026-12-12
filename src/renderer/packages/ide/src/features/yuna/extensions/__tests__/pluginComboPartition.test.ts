/**
 * @jest-environment jsdom
 */
/**
 * combo 分片用例：官方 MAX_COMBO_URL_BYTES 分区语义的宿主条目化等价。
 */
import { MAX_COMBO_URL_BYTES, partitionComboItems } from '../usePluginClientSlots';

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
});
