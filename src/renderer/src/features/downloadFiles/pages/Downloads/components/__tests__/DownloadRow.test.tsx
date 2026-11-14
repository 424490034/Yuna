import type { MenuProps } from 'antd';
import { buildMenuItems } from '../DownloadRow';
import type { DownloadTaskView } from '../../types';

/** 构造任务视图 */
const createTask = (
  overrides: Partial<DownloadTaskView> = {},
): DownloadTaskView => ({
  id: 'gid-1',
  name: 'demo.zip',
  type: 'bt',
  status: 'active',
  tone: 'downloading',
  statusText: '下载中',
  totalBytes: 1000,
  completedBytes: 400,
  downloadSpeed: 100,
  uploadSpeed: 0,
  connections: 4,
  etaSeconds: 6,
  dir: 'C:/downloads',
  createdAt: Date.now(),
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: true,
  uris: ['magnet:?xt=urn:btih:demo'],
  isSeeding: false,
  ...overrides,
});

/** 收集菜单项标识 */
const collectKeys = (items: MenuProps['items']) =>
  (items ?? []).flatMap((item) => {
    if (!item || !('key' in item) || item.key === undefined) {
      return [];
    }
    return [`${item.key}`];
  });

describe('DownloadRow 存储菜单', () => {
  it('不可管理存储时不显示存储入口', () => {
    const keys = collectKeys(
      buildMenuItems(createTask({ canManageStorage: false })),
    );

    expect(keys).not.toContain('bt-move');
    expect(keys).not.toContain('bt-locate');
    expect(keys).not.toContain('bt-recheck');
  });

  it('可管理存储时显示三项存储入口', () => {
    const keys = collectKeys(
      buildMenuItems(createTask({ canManageStorage: true })),
    );

    expect(keys).toContain('bt-move');
    expect(keys).toContain('bt-locate');
    expect(keys).toContain('bt-recheck');
  });

  it('其他 BT 菜单不受存储标记影响', () => {
    const keys = collectKeys(
      buildMenuItems(
        createTask({ canManageStorage: false, status: 'complete' }),
      ),
    );

    expect(keys).toContain('reseed');
    expect(keys).toContain('redownload');
  });
});

describe('DownloadRow 文件与链接菜单', () => {
  it('已完成非 BT 任务显示打开文件', () => {
    const keys = collectKeys(
      buildMenuItems(
        createTask({ status: 'complete', isBitTorrent: false, type: 'http' }),
      ),
    );

    expect(keys).toContain('open-file');
  });

  it('已完成 BT 任务不显示打开文件', () => {
    const keys = collectKeys(
      buildMenuItems(createTask({ status: 'complete' })),
    );

    expect(keys).not.toContain('open-file');
  });

  it('BT 任务显示复制磁力链接', () => {
    const keys = collectKeys(buildMenuItems(createTask()));

    expect(keys).toContain('copy-magnet');
  });

  it('非 BT 任务不显示复制磁力链接', () => {
    const keys = collectKeys(
      buildMenuItems(createTask({ isBitTorrent: false, type: 'http' })),
    );

    expect(keys).not.toContain('copy-magnet');
  });

  it('HTTP 错误任务显示带参数重试', () => {
    const keys = collectKeys(
      buildMenuItems(
        createTask({ status: 'error', isBitTorrent: false, type: 'http' }),
      ),
    );

    expect(keys).toContain('retry-with-params');
  });

  it('BT 错误任务不显示带参数重试', () => {
    const keys = collectKeys(
      buildMenuItems(createTask({ status: 'error', isBitTorrent: true })),
    );

    expect(keys).not.toContain('retry-with-params');
  });
});
