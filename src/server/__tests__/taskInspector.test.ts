/**
 * @jest-environment node
 */
import {
  INSPECTOR_LIMITS,
  buildTaskInspector,
  mapInspectorPeers,
  mapInspectorPieces,
  mapInspectorServers,
  mapInspectorTrackers,
  mapInspectorUris,
  sanitizeInspectorOptions,
  sanitizeUri,
} from '../core/taskInspector';
import type { Aria2TaskRaw } from '../core/taskMapper';
import type { TaskDto } from '../core/types';

/** 基础任务 */
const baseTask: TaskDto = {
  gid: '0123456789abcdef',
  status: 'active',
  name: 'demo',
  dir: '/downloads',
  totalLength: 100,
  completedLength: 50,
  downloadSpeed: 1,
  uploadSpeed: 2,
  progress: 50,
  connections: 1,
  isBt: true,
  errorCode: '',
  errorMessage: '',
  files: [],
};

describe('task inspector mapper', () => {
  it('映射 Tracker、地址、节点与服务器', () => {
    expect(
      mapInspectorTrackers([
        { announce: 'udp://tracker.example:6969/announce', tier: '1' },
      ]),
    ).toEqual([{ uri: 'udp://tracker.example:6969/announce', tier: 1 }]);

    expect(
      mapInspectorUris([{ uri: 'https://example.com/a.zip', status: 'used' }]),
    ).toEqual([{ uri: 'https://example.com/a.zip', status: 'used' }]);

    const peers = mapInspectorPeers([
      {
        peerId: 'peer-1',
        ip: '127.0.0.2',
        port: '6881',
        amChoking: 'false',
        peerChoking: 'true',
        downloadSpeed: '12',
        uploadSpeed: '34',
        seeder: 'true',
      },
    ]);
    expect(peers).toEqual([
      {
        peerId: 'peer-1',
        ip: '127.0.0.2',
        port: 6881,
        amChoking: false,
        peerChoking: true,
        downloadSpeed: 12,
        uploadSpeed: 34,
        seeder: true,
      },
    ]);

    expect(
      mapInspectorServers([
        {
          index: '1',
          servers: [
            {
              uri: 'https://example.com/a.zip',
              currentUri: 'https://example.com/a.zip?token=1',
              downloadSpeed: '99',
            },
          ],
        },
      ]),
    ).toEqual([
      {
        index: 1,
        uri: 'https://example.com/a.zip',
        currentUri: 'https://example.com/a.zip?token=1',
        downloadSpeed: 99,
      },
    ]);
  });

  it('缺失数据返回空列表', () => {
    expect(mapInspectorTrackers(undefined)).toEqual([]);
    expect(mapInspectorUris(undefined)).toEqual([]);
    expect(mapInspectorPeers(undefined)).toEqual([]);
    expect(mapInspectorServers(undefined)).toEqual([]);
    expect(sanitizeInspectorOptions(undefined)).toEqual({});
    expect(mapInspectorPieces({})).toBeUndefined();
  });

  it('限制节点、服务器与地址数量', () => {
    const manyPeers = Array.from(
      { length: INSPECTOR_LIMITS.peers + 5 },
      (_item, index) => ({ ip: `10.0.0.${index}`, port: '1' }),
    );
    expect(mapInspectorPeers(manyPeers)).toHaveLength(INSPECTOR_LIMITS.peers);

    const manyServers = Array.from(
      { length: INSPECTOR_LIMITS.servers + 5 },
      (_item, index) => ({
        index: String(index + 1),
        servers: [{ uri: `https://example.com/${index}` }],
      }),
    );
    expect(mapInspectorServers(manyServers)).toHaveLength(
      INSPECTOR_LIMITS.servers,
    );

    const manyUris = Array.from(
      { length: INSPECTOR_LIMITS.uris + 5 },
      (_item, index) => ({ uri: `https://example.com/${index}` }),
    );
    expect(mapInspectorUris(manyUris)).toHaveLength(INSPECTOR_LIMITS.uris);
  });

  it('过滤敏感选项并保留安全路径字段', () => {
    const options = sanitizeInspectorOptions({
      header: 'Authorization: token',
      'http-passwd': 'secret',
      'input-file': '/tmp/a.torrent',
      dir: '/downloads',
      out: 'a.zip',
      'max-tries': '3',
      'auto-file-renaming': 'true',
      'on-download-complete': '/usr/bin/notify',
      long: 'x'.repeat(INSPECTOR_LIMITS.optionValue + 10),
    });
    expect(options.header).toBeUndefined();
    expect(options['http-passwd']).toBeUndefined();
    expect(options['input-file']).toBeUndefined();
    expect(options['on-download-complete']).toBeUndefined();
    expect(options.dir).toBe('/downloads');
    expect(options.out).toBe('a.zip');
    expect(options['max-tries']).toBe('3');
    expect(options['auto-file-renaming']).toBe('true');
    expect(options.long).toHaveLength(INSPECTOR_LIMITS.optionValue);
  });

  it('去除地址中的账号密码', () => {
    expect(sanitizeUri('https://user:pass@example.com/a.zip')).toBe(
      'https://example.com/a.zip',
    );
    expect(sanitizeUri('not a url')).toBe('not a url');
  });

  it('统计分片并截断超长位图', () => {
    const pieces = mapInspectorPieces({
      pieceLength: '16384',
      numPieces: '4',
      bitfield: 'f0',
    });
    expect(pieces).toMatchObject({
      pieceLength: 16384,
      numPieces: 4,
      bitfield: 'f0',
      bitfieldTruncated: false,
      completedPieces: 4,
    });

    const longPieces = mapInspectorPieces({
      pieceLength: '1',
      numPieces: '10000',
      bitfield: 'f'.repeat(INSPECTOR_LIMITS.bitfield + 10),
    });
    expect(longPieces?.bitfield).toHaveLength(INSPECTOR_LIMITS.bitfield);
    expect(longPieces?.bitfieldTruncated).toBe(true);
    expect(longPieces?.completedPieces).toBeUndefined();
  });

  it('在基础任务上合并检查器字段', () => {
    const raw: Aria2TaskRaw = {
      gid: baseTask.gid,
      trackers: [{ announce: 'udp://tracker.example:6969', tier: '0' }],
      uris: [{ uri: 'https://example.com/a.zip', status: 'used' }],
      pieceLength: '16384',
      numPieces: '2',
      bitfield: 'c0',
    };
    const result = buildTaskInspector(baseTask, raw, {
      options: { 'max-tries': '3' },
      peers: [{ ip: '127.0.0.2', port: '6881' }],
      servers: [{ index: '1', servers: [{ uri: 'https://example.com/a.zip' }] }],
    });
    expect(result.gid).toBe(baseTask.gid);
    expect(result.trackers).toHaveLength(1);
    expect(result.peers).toHaveLength(1);
    expect(result.servers).toHaveLength(1);
    expect(result.options).toEqual({ 'max-tries': '3' });
    expect(result.uris).toHaveLength(1);
    expect(result.pieces?.completedPieces).toBe(2);
  });

  it('地址方法失败时回退到原始任务地址', () => {
    const raw: Aria2TaskRaw = {
      gid: baseTask.gid,
      uris: [{ uri: 'https://example.com/fallback.zip', status: 'used' }],
    };
    const result = buildTaskInspector(baseTask, raw, {});
    expect(result.uris).toEqual([
      { uri: 'https://example.com/fallback.zip', status: 'used' },
    ]);
  });
});
