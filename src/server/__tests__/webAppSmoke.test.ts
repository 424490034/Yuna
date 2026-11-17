/**
 * @jest-environment jsdom
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

/** Web 静态目录 */
const webDir = path.join(__dirname, '..', 'web');
/** 以 CommonJS 方式加载 Web 脚本 */
const requireWeb = createRequire(__filename);

/**
 * 构建成功响应
 * @param body 响应体
 * @returns fetch 响应
 */
const okResponse = (body: unknown) => ({
  ok: true,
  status: 200,
  text: async () => JSON.stringify(body),
});

/** 示例任务 */
const sampleTask = {
  gid: '0123456789abcdef',
  status: 'active',
  name: 'demo.zip',
  dir: '/downloads',
  totalLength: 2048,
  completedLength: 1024,
  downloadSpeed: 512,
  uploadSpeed: 0,
  progress: 50,
  connections: 2,
  isBt: true,
  metadataReady: true,
  errorCode: '',
  errorMessage: '',
  files: [],
};

/** 模拟 fetch */
const fetchMock = jest.fn(async (input: unknown) => {
  const url = String(input);
  if (url.includes('/api/health')) {
    return okResponse({ engine: { reachable: true, version: 'test' } });
  }
  if (url.includes('/api/stats')) {
    return okResponse({
      stats: {
        downloadSpeed: 0,
        uploadSpeed: 0,
        numActive: 1,
        numWaiting: 0,
        numStopped: 0,
      },
    });
  }
  if (url.startsWith('/api/tasks/events')) {
    return okResponse({});
  }
  if (url.startsWith('/api/tasks?') || url === '/api/tasks') {
    const query = new URL(url, 'http://localhost').searchParams;
    return okResponse({
      tasks: [sampleTask],
      total: 120,
      query: {
        status: query.get('status') || 'all',
        offset: Number(query.get('offset') || 0),
        limit: Number(query.get('limit') || 50),
      },
    });
  }
  if (url.includes('/api/media/ffmpeg')) {
    return okResponse({ ffmpeg: { available: true, path: 'ffmpeg', source: 'test' } });
  }
  if (url.startsWith('/api/media')) {
    return okResponse({
      tasks: [
        {
          id: 'media-1',
          filename: 'video.mp4',
          kind: 'hls',
          status: 'downloading',
          progress: 50,
          downloadedBytes: 1024,
          totalBytes: 2048,
          segmentsCompleted: 1,
          segmentsTotal: 2,
          dir: '/downloads',
          outputPath: '/downloads/video.mp4',
          error: '',
        },
      ],
      total: 1,
    });
  }
  if (url.startsWith('/api/history')) {
    return okResponse({
      tasks: [
        {
          ...sampleTask,
          status: 'complete',
          gid: 'fedcba9876543210',
          name: 'old.zip',
          completedLength: 2048,
          progress: 100,
        },
      ],
      total: 1,
      degraded: false,
    });
  }
  if (url.startsWith('/api/notifications?') || url.startsWith('/api/notifications/unread-count')) {
    if (url.includes('unread-count')) {
      return okResponse({ unread: 1 });
    }
    return okResponse({
      notifications: [
        {
          id: 1,
          category: 'task-complete',
          severity: 'info',
          title: '任务完成',
          body: 'demo.zip 已完成',
          gid: 'fedcba9876543210',
          isRead: false,
          silent: false,
          createTime: 1700000000000,
        },
      ],
      total: 1,
      unread: 1,
      degraded: false,
    });
  }
  if (url.startsWith('/api/plugins/diagnostics')) {
    return okResponse({
      diagnostics: {
        generatedAt: 1,
        packagesRoot: '',
        trustRoot: { status: 'ok', source: 'builtin', keyIds: [] },
        signaturePolicy: { allowUnsigned: false, source: 'default' },
        totals: { installed: 1, enabled: 1, loadErrors: 0 },
        plugins: [
          {
            id: 'demo.plugin',
            name: 'Demo',
            version: '1.0.0',
            enabled: true,
            sourceType: 'directory',
            sourcePath: '',
            packageDir: '',
            digest: '',
            integrity: 'ok',
            signature: 'verified',
            installedAt: 1,
            updatedAt: 2,
            manifestErrors: [],
            commands: ['hello'],
            hostPermissions: [],
            hostPermissionRisk: 'low',
            recentLogs: [],
          },
        ],
      },
    });
  }
  if (url.startsWith('/api/plugins')) {
    return okResponse({
      plugins: [
        {
          manifest: {
            id: 'demo.plugin',
            name: 'Demo',
            version: '1.0.0',
            description: '示例插件',
            author: 'tester',
            commands: [{ id: 'hello', title: 'Hello', public: true }],
          },
          enabled: true,
          config: {},
          logs: [],
          record: {
            signatureStatus: 'verified',
            sourceType: 'directory',
            installedAt: 1,
            updatedAt: 2,
            grants: {},
          },
        },
      ],
    });
  }
  if (url.includes('/api/settings/directories')) {
    return okResponse({
      listing: {
        path: '/downloads',
        parentPath: null,
        breadcrumbs: [{ name: 'downloads', path: '/downloads' }],
        entries: [],
        truncated: false,
      },
      roots: [{ name: 'downloads', path: '/downloads' }],
    });
  }
  if (url.includes('/api/settings')) {
    return okResponse({
      settings: {
        proxyUrl: '',
        trackers: [],
        speedLimit: {
          base: { download: 0, upload: 0 },
          alt: { download: 0, upload: 0 },
          turtle: 'off',
        },
        notifications: {
          enabled: true,
          taskComplete: true,
          taskError: true,
          silent: false,
        },
      },
    });
  }
  if (url.includes('/api/speed-limit')) {
    return okResponse({
      state: {
        turtle: 'off',
        effective: { download: 0, upload: 0 },
        activeReason: 'none',
        scheduleActive: false,
        settings: {
          base: { download: 0, upload: 0 },
          alt: { download: 0, upload: 0 },
          turtle: 'off',
        },
        updatedAt: 1,
      },
    });
  }
  if (url.includes('/api/nat/status')) {
    return okResponse({
      status: {
        settings: { enabled: true, preferredProtocol: 'auto' },
        engine: { btPort: 6881, dhtPort: 6881, engineRunning: true },
        mapping: { clientActive: true, mappings: { 6881: true }, lastError: '' },
        phase: 'idle',
        capabilities: {},
      },
    });
  }
  if (url.includes('/api/geoip/status')) {
    return okResponse({
      status: {
        enabled: true,
        hasDatabase: true,
        loaded: true,
        source: 'local',
        entryCount: 10,
        databaseVersion: 'v1',
        lastUpdatedAt: 1,
        isDownloading: false,
        lastError: '',
      },
    });
  }
  if (url.includes('/api/auth/pair/pending')) {
    return okResponse({ requests: [] });
  }
  if (url.includes('/api/auth/sessions')) {
    return okResponse({ sessions: [] });
  }
  if (url.includes('/api/auth/session')) {
    return okResponse({
      principal: {
        id: 'operator',
        kind: 'operator',
        username: 'operator',
        displayName: 'Operator',
        roles: ['operator'],
      },
    });
  }
  if (url.includes('/api/auth/status')) {
    return okResponse({ auth: { oidcEnabled: false, ldapEnabled: false } });
  }
  if (url.includes('/api/auth/providers')) {
    return okResponse({ providers: { oidc: false, ldap: false } });
  }
  if (url.includes('/api/users')) {
    return okResponse({ users: [], total: 0 });
  }
  if (url.includes('/api/audit')) {
    return okResponse({ entries: [], total: 0 });
  }
  return okResponse({});
});

/**
 * 等待微任务队列清空
 */
const flush = async () => {
  for (let index = 0; index < 20; index += 1) {
    await Promise.resolve();
  }
};

describe('web ui smoke', () => {
  beforeAll(() => {
    const html = fs.readFileSync(path.join(webDir, 'index.html'), 'utf8');
    const bodyMatch = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
    document.body.innerHTML = bodyMatch ? bodyMatch[1] : '';
    (window as unknown as { fetch: unknown }).fetch = fetchMock;
    jest.useFakeTimers();
    requireWeb('../web/api.js');
    requireWeb('../web/ui.js');
    requireWeb('../web/dialogs.js');
    requireWeb('../web/features-tasks.js');
    requireWeb('../web/features-media.js');
    requireWeb('../web/features-history.js');
    requireWeb('../web/features-notifications.js');
    requireWeb('../web/features-plugins.js');
    requireWeb('../web/features-settings.js');
    requireWeb('../web/features-admin.js');
    requireWeb('../web/app.js');
  });

  afterAll(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('初始化全部分区且元素齐全', async () => {
    await flush();
    expect(document.querySelectorAll('.tab[data-tab]')).toHaveLength(7);
    expect(document.getElementById('admin-tab')?.hidden).toBe(false);
    expect(document.querySelectorAll('#tasks-body tr')).toHaveLength(1);
    expect(document.getElementById('tasks-body')).not.toBeNull();
    expect(document.getElementById('media-list')).not.toBeNull();
    expect(document.getElementById('history-body')).not.toBeNull();
    expect(document.getElementById('notifications-body')).not.toBeNull();
    expect(document.getElementById('plugins-list')).not.toBeNull();
    expect(document.getElementById('nat-status')).not.toBeNull();
    expect(fetchMock).toHaveBeenCalled();
    expect(document.querySelector('.skip-link')?.getAttribute('href')).toBe(
      '#main-content',
    );
    expect(document.getElementById('main-content')?.tagName).toBe('MAIN');
    expect(document.getElementById('app-alert')?.getAttribute('role')).toBe(
      'alert',
    );
    expect(document.getElementById('app-notice')?.getAttribute('role')).toBe(
      'status',
    );
    const downloadTab = document.querySelector<HTMLButtonElement>(
      '.tab[data-tab="download"]',
    );
    expect(downloadTab?.getAttribute('aria-controls')).toBe('panel-download');
    expect(downloadTab?.getAttribute('tabindex')).toBe('0');
    expect(
      document.getElementById('panel-download')?.getAttribute('role'),
    ).toBe('tabpanel');

    const ids = Array.from(document.querySelectorAll('[id]')).map(
      (node) => node.id,
    );
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('标签页切换只展示一个分区', async () => {
    const names = [
      'media',
      'history',
      'notifications',
      'plugins',
      'settings',
      'admin',
    ];
    for (const name of names) {
      const tab = document.querySelector<HTMLButtonElement>(
        `.tab[data-tab="${name}"]`,
      );
      expect(tab).not.toBeNull();
      tab?.click();
      await flush();
      const visible = Array.from(
        document.querySelectorAll<HTMLElement>('.tab-panel'),
      ).filter((panel) => !panel.hidden);
      expect(visible).toHaveLength(1);
      expect(visible[0].dataset.panel).toBe(name);
      if (name === 'media') {
        expect(document.querySelectorAll('#media-list .record')).toHaveLength(1);
      }
      if (name === 'history') {
        expect(document.querySelectorAll('#history-body .record')).toHaveLength(1);
      }
      if (name === 'notifications') {
        expect(
          document.querySelectorAll('#notifications-body .notice-item'),
        ).toHaveLength(1);
      }
      if (name === 'plugins') {
        expect(document.querySelectorAll('#plugins-list .plugin-card')).toHaveLength(1);
        expect(
          document.querySelectorAll('#plugin-diagnostics .diagnostics__item'),
        ).toHaveLength(1);
      }
      if (name === 'settings') {
        expect(
          document.querySelectorAll('#nat-status .status-line').length,
        ).toBeGreaterThan(0);
        expect(
          document.querySelectorAll('#geoip-status .status-line').length,
        ).toBeGreaterThan(0);
      }
    }
  });

  it('标签页支持方向键切换并维护焦点', async () => {
    const download = document.querySelector<HTMLButtonElement>(
      '.tab[data-tab="download"]',
    );
    expect(download).not.toBeNull();
    download?.focus();
    download?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    );
    await flush();
    const media = document.querySelector<HTMLButtonElement>(
      '.tab[data-tab="media"]',
    );
    expect(media?.getAttribute('aria-selected')).toBe('true');
    expect(media?.getAttribute('tabindex')).toBe('0');
    expect(document.activeElement).toBe(media);
    expect(document.getElementById('panel-media')?.hidden).toBe(false);
  });

  it('回填并保存通知偏好后刷新通知', async () => {
    document
      .querySelector<HTMLButtonElement>('.tab[data-tab="notifications"]')
      ?.click();
    await flush();
    const enabled = document.getElementById(
      'notifications-pref-enabled',
    ) as HTMLInputElement;
    const silent = document.getElementById(
      'notifications-pref-silent',
    ) as HTMLInputElement;
    expect(enabled.checked).toBe(true);
    expect(silent.checked).toBe(false);

    enabled.checked = false;
    silent.checked = true;
    const form = document.getElementById(
      'notifications-pref-form',
    ) as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/settings',
      expect.objectContaining({
        method: 'PUT',
        body: expect.stringContaining(
          '"notifications":{"enabled":false,"taskComplete":true,"taskError":true,"silent":true}',
        ),
      }),
    );
    expect(document.getElementById('notifications-pref-save')?.textContent).toBe(
      '保存偏好',
    );
    expect(document.getElementById('notifications-body')).not.toBeNull();
  });

  it('保存 NAT 设置并刷新状态', async () => {
    document
      .querySelector<HTMLButtonElement>('.tab[data-tab="settings"]')
      ?.click();
    await flush();
    const enabled = document.getElementById('nat-enabled') as HTMLInputElement;
    enabled.checked = true;
    (
      document.getElementById('nat-stun-servers') as HTMLTextAreaElement
    ).value = 'stun.example.com:3478';
    const form = document.getElementById('nat-settings-form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/settings',
      expect.objectContaining({
        method: 'PUT',
        body: expect.stringContaining(
          '"stunServers":["stun.example.com:3478"]',
        ),
      }),
    );
    expect(fetchMock).toHaveBeenCalledWith('/api/nat/status', expect.anything());
  });

  it('保存 GeoIP 设置并刷新状态', async () => {
    (
      document.getElementById('geoip-source') as HTMLSelectElement
    ).value = 'custom';
    (
      document.getElementById('geoip-custom-url') as HTMLInputElement
    ).value = 'https://example.com/geoip.csv';
    (document.getElementById('geoip-enabled') as HTMLInputElement).checked =
      true;
    const form = document.getElementById(
      'geoip-settings-form',
    ) as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/settings',
      expect.objectContaining({
        method: 'PUT',
        body: expect.stringContaining('"geoip":{"enabled":true'),
      }),
    );
    expect(
      fetchMock,
    ).toHaveBeenCalledWith('/api/geoip/status', expect.anything());
  });

  it('任务分页展示页码并切换偏移', async () => {
    document
      .querySelector<HTMLButtonElement>('.tab[data-tab="download"]')
      ?.click();
    await flush();
    expect(document.getElementById('task-page-size')).not.toBeNull();
    expect(document.getElementById('tasks-page-info')?.textContent).toContain(
      '共 120 条',
    );
    const next = document.getElementById(
      'tasks-next',
    ) as HTMLButtonElement;
    expect(next.disabled).toBe(false);
    next.click();
    await flush();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/tasks?status=all&offset=50&limit=50',
      expect.anything(),
    );
    expect(document.getElementById('tasks-page-info')?.textContent).toContain(
      '第 2 / 3 页',
    );
  });

  it('通过更新入口提交插件更新', async () => {
    document
      .querySelector<HTMLButtonElement>('.tab[data-tab="plugins"]')
      ?.click();
    await flush();
    const updateButton = document.querySelector<HTMLButtonElement>(
      '#plugins-list button[data-action="update"]',
    );
    expect(updateButton).not.toBeNull();
    updateButton?.click();
    await flush();
    const pathInput = document.getElementById(
      'plugin-update-source',
    ) as HTMLInputElement;
    expect(pathInput).not.toBeNull();
    pathInput.value = 'C:/plugins/demo-next';
    (
      document.getElementById('plugin-update-consent') as HTMLInputElement
    ).checked = true;
    const actions = document.querySelectorAll<HTMLButtonElement>(
      '#modal-actions button',
    );
    actions[actions.length - 1]?.click();
    await flush();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/plugins/demo.plugin/update',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('"sourcePath":"C:/plugins/demo-next"'),
      }),
    );
    expect(document.getElementById('modal')?.hidden).toBe(true);
  });
});
