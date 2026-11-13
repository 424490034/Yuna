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
