import type { MenuProps } from 'antd';
import { buildMenuItems } from '../DownloadRow';
import type { DownloadTaskView } from '../../types';
import type { DownloadPluginDescriptor } from '../../../../../../../../main/utils/downloadPlugins/types';

/** 构造插件描述 */
const createPlugin = (
  overrides: Partial<DownloadPluginDescriptor> = {},
): DownloadPluginDescriptor =>
  ({
    enabled: true,
    config: {},
    configFields: [],
    logs: [],
    manifest: {
      id: 'example.operations',
      name: '示例插件',
      version: '1.0.0',
      description: '',
      author: '',
      builtin: false,
      enabled: true,
      hooks: ['beforeCreate'],
      permissions: ['log'],
      config: [],
      commands: [{ id: 'inspect', title: '检查' }],
      operations: [
        {
          id: 'inspect-task',
          title: '检查任务',
          command: 'inspect',
          statuses: ['active'],
        },
      ],
    },
    ...overrides,
  }) as DownloadPluginDescriptor;

/** 递归查找菜单项 */
const findMenuItem = (
  items: MenuProps['items'],
  key: string,
): NonNullable<MenuProps['items']>[number] | undefined => {
  for (const item of items ?? []) {
    if (!item) {
      continue;
    }
    if ('key' in item && item.key === key) {
      return item;
    }
    if ('children' in item && item.children) {
      const found = findMenuItem(item.children, key);
      if (found) {
        return found;
      }
    }
  }
  return undefined;
};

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

describe('DownloadRow 移除入口', () => {
  it('仅保留一个移除任务入口', () => {
    const keys = collectKeys(buildMenuItems(createTask()));
    const removeKeys = keys.filter(
      (key) => key === 'remove' || key === 'remove-files',
    );

    expect(removeKeys).toEqual(['remove']);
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

describe('DownloadRow 插件任务操作菜单', () => {
  it('状态匹配时在插件操作分组展示任务操作', () => {
    const items = buildMenuItems(createTask({ status: 'active' }), [
      createPlugin(),
    ]);

    expect(findMenuItem(items, 'plugin-actions')).toBeDefined();
    expect(
      findMenuItem(items, 'plugin-operation:example.operations:inspect-task'),
    ).toBeDefined();
  });

  it('任务状态不匹配时不展示插件操作', () => {
    const items = buildMenuItems(createTask({ status: 'complete' }), [
      createPlugin(),
    ]);

    expect(findMenuItem(items, 'plugin-actions')).toBeUndefined();
  });

  it('插件停用或命令缺失时不展示插件操作', () => {
    const disabled = buildMenuItems(createTask({ status: 'active' }), [
      createPlugin({ enabled: false }),
    ]);
    expect(findMenuItem(disabled, 'plugin-actions')).toBeUndefined();

    const missingCommand = createPlugin();
    missingCommand.manifest.commands = [];
    const items = buildMenuItems(createTask({ status: 'active' }), [
      missingCommand,
    ]);
    expect(findMenuItem(items, 'plugin-actions')).toBeUndefined();
  });
});

describe('DownloadRow 强制暂停操作', () => {
  it('活动任务菜单包含强制暂停操作', () => {
    const keys = collectKeys(buildMenuItems(createTask({ status: 'active' })));

    expect(keys).toContain('pause');
    expect(keys).toContain('force-pause');
  });

  it('非活动任务菜单不包含强制暂停操作', () => {
    const keys = collectKeys(buildMenuItems(createTask({ status: 'paused' })));

    expect(keys).not.toContain('force-pause');
  });
});
