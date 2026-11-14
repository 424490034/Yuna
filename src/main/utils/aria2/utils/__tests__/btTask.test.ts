import { join, resolve } from 'node:path';
import {
  buildMagnetUri,
  buildReAddOptions,
  checkReAddMode,
  collectReAddUris,
  collectTaskTargetPaths,
  collectTrackerUrls,
  extractMagnetInfoHash,
  filterReAddUris,
  getRelativeTaskPath,
  isBtTask,
  isReAddUri,
  isValidInfoHash,
} from '../btTask';

describe('extractMagnetInfoHash', () => {
  it('从磁力链接提取并归一化 info hash', () => {
    expect(
      extractMagnetInfoHash(
        'magnet:?xt=urn:btih:ABCDEF0123456789ABCDEF0123456789ABCDEF01&dn=demo',
      ),
    ).toBe('abcdef0123456789abcdef0123456789abcdef01');
  });

  it('非磁力链接返回空字符串', () => {
    expect(extractMagnetInfoHash('https://example.com/file.bin')).toBe('');
  });
});

describe('filterReAddUris', () => {
  it('仅保留支持的协议并去重', () => {
    const result = filterReAddUris([
      'magnet:?xt=urn:btih:abc',
      ' https://example.com/file.bin ',
      'http://example.com/file.bin',
      'ftp://example.com/file.bin',
      'thunder://abc',
      'https://example.com/file.bin',
      '',
    ]);

    expect(result).toEqual([
      'magnet:?xt=urn:btih:abc',
      'https://example.com/file.bin',
      'http://example.com/file.bin',
      'ftp://example.com/file.bin',
    ]);
  });

  it('判断单个 URI 是否支持重加', () => {
    expect(isReAddUri('magnet:?xt=urn:btih:abc')).toBe(true);
    expect(isReAddUri('https://example.com/file.bin')).toBe(true);
    expect(isReAddUri('ftp://example.com/file.bin')).toBe(true);
    expect(isReAddUri('thunder://abc')).toBe(false);
  });
});

describe('collectReAddUris', () => {
  it('合并任务 URI 和文件 URI 并过滤', () => {
    const result = collectReAddUris(
      [
        [{ uri: 'magnet:?xt=urn:btih:abc' }],
        [{ uri: 'thunder://abc' }],
      ],
      [
        { path: 'a.bin', uris: [{ uri: 'https://example.com/a.bin' }] },
        { path: 'b.bin', uris: [{ uri: 'ftp://example.com/b.bin' }] },
      ],
    );

    expect(result).toEqual([
      'magnet:?xt=urn:btih:abc',
      'https://example.com/a.bin',
      'ftp://example.com/b.bin',
    ]);
  });

  it('兼容平铺的任务 URI 结构', () => {
    const result = collectReAddUris([
      { uri: 'magnet:?xt=urn:btih:abc' },
      { uri: 'https://example.com/a.bin' },
    ]);

    expect(result).toEqual([
      'magnet:?xt=urn:btih:abc',
      'https://example.com/a.bin',
    ]);
  });
});

describe('isBtTask', () => {
  it('存在 infoHash 或 bittorrent 时判定为 BT 任务', () => {
    expect(isBtTask({ infoHash: 'abc' })).toBe(true);
    expect(isBtTask({ bittorrent: { mode: 'multi' } })).toBe(true);
    expect(isBtTask({})).toBe(false);
  });
});

describe('checkReAddMode', () => {
  it('retry 仅允许 error 和 removed', () => {
    expect(() =>
      checkReAddMode({ mode: 'retry', status: 'error', isBt: false }),
    ).not.toThrow();
    expect(() =>
      checkReAddMode({ mode: 'retry', status: 'removed', isBt: false }),
    ).not.toThrow();
    expect(() =>
      checkReAddMode({ mode: 'retry', status: 'active', isBt: false }),
    ).toThrow('仅失败或已移除的任务支持重试');
  });

  it('redownload 仅允许 complete 和 error', () => {
    expect(() =>
      checkReAddMode({ mode: 'redownload', status: 'complete', isBt: false }),
    ).not.toThrow();
    expect(() =>
      checkReAddMode({ mode: 'redownload', status: 'error', isBt: false }),
    ).not.toThrow();
    expect(() =>
      checkReAddMode({ mode: 'redownload', status: 'paused', isBt: false }),
    ).toThrow('仅已完成或失败的任务支持重新下载');
  });

  it('reseed 仅允许已完成的 BT 任务', () => {
    expect(() =>
      checkReAddMode({ mode: 'reseed', status: 'complete', isBt: true }),
    ).not.toThrow();
    expect(() =>
      checkReAddMode({ mode: 'reseed', status: 'complete', isBt: false }),
    ).toThrow('仅已完成的 BT 任务支持重新做种');
    expect(() =>
      checkReAddMode({ mode: 'reseed', status: 'active', isBt: true }),
    ).toThrow('仅已完成的 BT 任务支持重新做种');
  });
});

describe('buildReAddOptions', () => {
  const originalOptions = {
    dir: 'D:/downloads',
    seedRatio: '1.0',
    seedTime: '60',
    selectFile: '1-2',
    header: ['a: b', 'c: d'],
  };

  it('retry 保留原选项', () => {
    const result = buildReAddOptions({
      mode: 'retry',
      originalOptions,
    });

    expect(result).toEqual({
      dir: 'D:/downloads',
      seedRatio: '1.0',
      seedTime: '60',
      selectFile: '1-2',
      header: 'a: b\nc: d',
    });
  });

  it('reseed 设置 seedRatio 为 0 并移除 seedTime', () => {
    const result = buildReAddOptions({
      mode: 'reseed',
      originalOptions,
    });

    expect(result.seedRatio).toBe('0');
    expect(result.seedTime).toBeUndefined();
    expect(result.checkIntegrity).toBe('true');
    expect(result.dir).toBe('D:/downloads');
  });

  it('redownload 默认不覆盖且关闭自动重命名', () => {
    const result = buildReAddOptions({
      mode: 'redownload',
      originalOptions,
    });

    expect(result.allowOverwrite).toBeUndefined();
    expect(result.autoFileRenaming).toBe('false');
  });

  it('redownload 显式确认后才允许覆盖', () => {
    const result = buildReAddOptions({
      mode: 'redownload',
      originalOptions: { allowOverwrite: 'true' },
      overwrite: true,
    });

    expect(result.allowOverwrite).toBe('true');
    expect(result.autoFileRenaming).toBe('false');
  });

  it('overwrite 为 true 时补充覆盖选项', () => {
    const result = buildReAddOptions({
      mode: 'retry',
      originalOptions: {},
      overwrite: true,
    });

    expect(result.allowOverwrite).toBe('true');
  });
});

describe('getRelativeTaskPath', () => {
  it('生成相对任务目录的文件路径', () => {
    const dir = resolve('downloads', 'task');
    const file = resolve(dir, 'sub', 'a.bin');

    expect(getRelativeTaskPath(file, dir)).toBe(join('sub', 'a.bin'));
  });

  it('目录外路径返回空字符串', () => {
    const dir = resolve('downloads', 'task');
    const file = resolve('downloads', 'other', 'a.bin');

    expect(getRelativeTaskPath(file, dir)).toBe('');
  });
});

describe('isValidInfoHash', () => {
  it('接受 40 位十六进制与 32 位 Base32', () => {
    expect(isValidInfoHash('A'.repeat(40))).toBe(true);
    expect(isValidInfoHash('A'.repeat(32))).toBe(true);
  });

  it('拒绝长度或字符不合法的 hash', () => {
    expect(isValidInfoHash('abc')).toBe(false);
    expect(isValidInfoHash('Z'.repeat(40))).toBe(false);
  });
});

describe('collectTrackerUrls', () => {
  it('展平 announceList 并去重 tracker', () => {
    expect(
      collectTrackerUrls(
        [['udp://a:1/announce'], ['udp://a:1/announce', 'https://b/announce']],
        [' https://c/announce '],
      ),
    ).toEqual([
      'udp://a:1/announce',
      'https://b/announce',
      'https://c/announce',
    ]);
  });
});

describe('buildMagnetUri', () => {
  it('基于 info hash 与 tracker 重建磁力链接', () => {
    const magnet = buildMagnetUri({
      infoHash: 'ABCDEF0123456789ABCDEF0123456789ABCDEF01',
      name: '演示 文件.mkv',
      announceList: [['udp://tracker.example:80/announce']],
      trackers: ['https://tracker.example/announce'],
    });

    expect(magnet).toBe(
      `magnet:?xt=urn:btih:ABCDEF0123456789ABCDEF0123456789ABCDEF01&dn=${encodeURIComponent(
        '演示 文件.mkv',
      )}&tr=${encodeURIComponent(
        'udp://tracker.example:80/announce',
      )}&tr=${encodeURIComponent('https://tracker.example/announce')}`,
    );
  });

  it('缺少合法 info hash 时返回 null', () => {
    expect(buildMagnetUri({ infoHash: '' })).toBeNull();
    expect(buildMagnetUri({ infoHash: 'not-a-hash' })).toBeNull();
  });
});

describe('collectTaskTargetPaths', () => {
  it('优先返回去重后的文件绝对路径', () => {
    expect(
      collectTaskTargetPaths({
        dir: '/downloads',
        files: [{ path: '/downloads/a.bin' }, { path: '/downloads/a.bin' }],
      }),
    ).toEqual(['/downloads/a.bin']);
  });

  it('没有文件明细时回退到任务目录', () => {
    expect(collectTaskTargetPaths({ dir: '/downloads', files: [] })).toEqual([
      '/downloads',
    ]);
    expect(collectTaskTargetPaths({})).toEqual([]);
  });
});
