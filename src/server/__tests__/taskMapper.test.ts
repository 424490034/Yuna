/**
 * @jest-environment node
 */
import { mapAria2Task } from '../core/taskMapper';
import type { Aria2TaskRaw } from '../core/taskMapper';

/** 单文件 HTTP 任务 */
const httpTask: Aria2TaskRaw = {
  gid: '0123456789abcdef',
  status: 'active',
  totalLength: '1000',
  completedLength: '250',
  downloadSpeed: '120',
  uploadSpeed: '0',
  connections: '3',
  dir: '/downloads',
  files: [
    {
      index: '1',
      path: '/downloads/file.iso',
      length: '1000',
      completedLength: '250',
      selected: 'true',
      uris: [{ uri: 'https://example.com/file.iso', status: 'used' }],
    },
  ],
};

describe('task mapper', () => {
  it('映射基础字段与进度', () => {
    const task = mapAria2Task(httpTask);
    expect(task.gid).toBe('0123456789abcdef');
    expect(task.name).toBe('file.iso');
    expect(task.totalLength).toBe(1000);
    expect(task.completedLength).toBe(250);
    expect(task.downloadSpeed).toBe(120);
    expect(task.progress).toBe(25);
    expect(task.connections).toBe(3);
    expect(task.isBt).toBe(false);
    expect(task.files).toHaveLength(1);
    expect(task.files[0].selected).toBe(true);
    expect(task.files[0].uris).toEqual(['https://example.com/file.iso']);
  });

  it('优先使用 BT 元信息名称', () => {
    const task = mapAria2Task({
      ...httpTask,
      bittorrent: { info: { name: 'ubuntu.iso' } },
    });
    expect(task.name).toBe('ubuntu.iso');
    expect(task.isBt).toBe(true);
  });

  it('从 URI 推导名称并安全解码', () => {
    const task = mapAria2Task({
      gid: 'fedcba9876543210',
      files: [{ uris: [{ uri: 'https://example.com/a%20b.zip' }] }],
    });
    expect(task.name).toBe('a b.zip');
    expect(task.progress).toBeNull();
  });

  it('映射 BT 详情字段并安全转换', () => {
    const task = mapAria2Task({
      ...httpTask,
      infoHash: 'abcdef1234567890abcdef1234567890abcdef12',
      bittorrent: { info: { name: 'ubuntu.iso' } },
      numSeeders: '7',
      seeder: 'true',
      verifiedLength: '128',
      verifyIntegrityPending: 'true',
    });
    expect(task.infoHash).toBe('abcdef1234567890abcdef1234567890abcdef12');
    expect(task.bittorrentName).toBe('ubuntu.iso');
    expect(task.metadataReady).toBe(true);
    expect(task.numSeeders).toBe(7);
    expect(task.seeder).toBe(true);
    expect(task.verifiedLength).toBe(128);
    expect(task.verifyIntegrityPending).toBe(true);
    expect(task.isBt).toBe(true);
  });

  it('非 BT 任务不携带 BT 字段', () => {
    const task = mapAria2Task(httpTask);
    expect(task.infoHash).toBeUndefined();
    expect(task.bittorrentName).toBeUndefined();
    expect(task.metadataReady).toBeUndefined();
    expect(task.numSeeders).toBeUndefined();
    expect(task.seeder).toBeUndefined();
    expect(task.verifiedLength).toBeUndefined();
    expect(task.verifyIntegrityPending).toBeUndefined();
  });

  it('缺失或非法字段使用安全默认值', () => {
    const task = mapAria2Task({
      gid: 'fedcba9876543210',
      totalLength: 'not-a-number',
      connections: '-1',
    });
    expect(task.name).toBe('fedcba9876543210');
    expect(task.totalLength).toBe(0);
    expect(task.connections).toBe(0);
    expect(task.progress).toBeNull();
    expect(task.files).toEqual([]);
  });
});
