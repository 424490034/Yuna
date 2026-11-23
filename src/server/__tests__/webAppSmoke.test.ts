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
  if (url.includes('/inspector')) {
    return okResponse({
      task: {
        ...sampleTask,
        trackers: [
          { uri: 'udp://tracker.example:6969/announce', tier: 0 },
        ],
        peers: [
          {
            peerId: 'peer-1',
            ip: '127.0.0.2',
            port: 6881,
            amChoking: false,
            peerChoking: false,
            downloadSpeed: 1,
            uploadSpeed: 2,
            seeder: true,
          },
        ],
        servers: [
          {
            index: 1,
            uri: 'https://example.com/demo.zip',
            currentUri: 'https://example.com/demo.zip',
            downloadSpeed: 3,
          },
        ],
        options: { 'max-tries': '3' },
        uris: [{ uri: 'https://example.com/demo.zip', status: 'used' }],
        pieces: {
          pieceLength: 16384,
          numPieces: 4,
          bitfield: 'f0',
          bitfieldTruncated: false,
          completedPieces: 4,
        },
      },
    });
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
  if (url.includes('/api/settings/tuning/recommendation')) {
    return okResponse({
      tuning: {
        maxConcurrentDownloads: 8,
        split: 4,
        maxConnectionPerServer: 8,
        minSplitSize: 20971520,
        diskCache: 33554432,
        fileAllocation: 'prealloc',
        btMaxPeers: 100,
        btRequestPeerSpeedLimit: 51200,
        seedRatio: 0,
        seedTime: 0,
        maxOverallDownloadLimit: 0,
        maxOverallUploadLimit: 0,
      },
      stats: {
        downloadSpeed: 1024,
        uploadSpeed: 0,
        numActive: 2,
        numWaiting: 1,
        numStopped: 0,
        numStoppedTotal: 0,
      },
      recommendations: [
        {
          field: 'seedRatio',
          currentValue: 0,
          recommendedValue: 1,
          reason: '当前未限制做种比例，建议设置为 1.0。',
        },
      ],
      generatedAt: 1,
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
        proxyUsername: '',
        proxyPasswordConfigured: false,
        trackers: [],
        blacklist: ['http://blocked.example/announce'],
        sourceUrl: 'https://example.com/trackers.txt',
        probeEnabled: false,
        autoSyncHours: 12,
        minSuccessRate: 0.8,
        speedLimit: {
          base: { download: 0, upload: 0 },
          alt: { download: 0, upload: 0 },
          turtle: 'off',
        },
        tuning: {
          maxConcurrentDownloads: 8,
          split: 4,
          maxConnectionPerServer: 8,
          minSplitSize: 20971520,
          diskCache: 33554432,
          fileAllocation: 'prealloc',
          btMaxPeers: 100,
          btRequestPeerSpeedLimit: 51200,
          seedRatio: 0,
          seedTime: 0,
          maxOverallDownloadLimit: 0,
          maxOverallUploadLimit: 0,
        },
        notifications: {
          enabled: true,
          taskComplete: true,
          taskError: true,
          system: true,
          plugin: false,
          silent: false,
          durationSec: 15,
          silentHours: { enabled: true, start: '23:00', end: '06:30' },
          unreadPolicy: { byDefault: false, silentUnread: false },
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
    requireWeb('../web/task-inspector-panels.js');
    requireWeb('../web/task-inspector.js');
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
    expect(
      document.querySelector('#notifications-category option[value="plugin"]'),
    ).not.toBeNull();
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

  it('打开任务检查器并渲染标签面板', async () => {
    await flush();
    const openButton = document.querySelector<HTMLButtonElement>(
      'button[data-action="inspector"]',
    );
    expect(openButton).not.toBeNull();
    openButton?.click();
    await flush();
    expect(document.getElementById('modal')?.hidden).toBe(false);
    expect(document.querySelector('.inspector')).not.toBeNull();
    const tabs = Array.from(
      document.querySelectorAll<HTMLButtonElement>('.inspector__tab'),
    );
    expect(tabs.length).toBeGreaterThan(0);
    const trackerTab = tabs.find((tab) => tab.textContent === 'Tracker');
    expect(trackerTab).toBeDefined();
    trackerTab?.click();
    await flush();
    expect(
      document.querySelector('.inspector__body')?.textContent,
    ).toContain('tracker.example');
    document.getElementById('modal-close')?.click();
    await flush();
    expect(document.getElementById('modal')?.hidden).toBe(true);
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

  it('标签页支持 Home、End 与 ArrowLeft 切换', async () => {
    const download = document.querySelector<HTMLButtonElement>(
      '.tab[data-tab="download"]',
    );
    const admin = document.getElementById(
      'admin-tab',
    ) as HTMLButtonElement | null;
    expect(download).not.toBeNull();
    expect(admin).not.toBeNull();

    download?.focus();
    download?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'End', bubbles: true }),
    );
    await flush();
    expect(admin?.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(admin);
    expect(document.getElementById('panel-admin')?.hidden).toBe(false);

    admin?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Home', bubbles: true }),
    );
    await flush();
    expect(download?.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(download);
    expect(document.getElementById('panel-download')?.hidden).toBe(false);

    download?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
    );
    await flush();
    expect(admin?.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(admin);
  });

  it('窄屏关键控件与可访问名称齐全', async () => {
    document
      .querySelector<HTMLButtonElement>('.tab[data-tab="download"]')
      ?.click();
    await flush();

    const tableWrap = document.querySelector('.table-wrap');
    expect(tableWrap?.getAttribute('role')).toBe('region');
    expect(tableWrap?.getAttribute('aria-label')).toBe('任务列表');
    expect(tableWrap?.getAttribute('tabindex')).toBe('0');
    expect(document.getElementById('task-filter')?.getAttribute('aria-label')).toBe(
      '任务状态筛选',
    );
    expect(
      document.getElementById('task-page-size')?.getAttribute('aria-label'),
    ).toBe('每页条数');
    [
      'pause-all',
      'resume-all',
      'batch-pause',
      'batch-remove',
      'batch-delete-files',
      'tasks-prev',
      'tasks-next',
    ].forEach((id) => {
      expect(document.getElementById(id)).not.toBeNull();
    });

    const checkbox = document.querySelector<HTMLInputElement>(
      '#tasks-body input[data-select-gid]',
    );
    expect(checkbox?.getAttribute('aria-label')).toBe('选择任务 demo.zip');
    const progress = document.querySelector('#tasks-body .progress');
    expect(progress?.getAttribute('role')).toBe('progressbar');
    expect(progress?.getAttribute('aria-valuenow')).toBe('50');

    document
      .querySelector<HTMLButtonElement>('.tab[data-tab="settings"]')
      ?.click();
    await flush();
    [
      'proxy-url',
      'tracker-source',
      'speed-base-download',
      'tuning-split',
      'nat-preferred-protocol',
      'geoip-source',
    ].forEach((id) => {
      expect(document.getElementById(id)).not.toBeNull();
    });
  });

  it('回填并保存通知偏好后刷新通知', async () => {
    document
      .querySelector<HTMLButtonElement>('.tab[data-tab="notifications"]')
      ?.click();
    await flush();
    const enabled = document.getElementById(
      'notifications-pref-enabled',
    ) as HTMLInputElement;
    const system = document.getElementById(
      'notifications-pref-system',
    ) as HTMLInputElement;
    const plugin = document.getElementById(
      'notifications-pref-plugin',
    ) as HTMLInputElement;
    const silent = document.getElementById(
      'notifications-pref-silent',
    ) as HTMLInputElement;
    const duration = document.getElementById(
      'notifications-pref-duration',
    ) as HTMLInputElement;
    const silentHoursEnabled = document.getElementById(
      'notifications-pref-silent-hours-enabled',
    ) as HTMLInputElement;
    const silentHoursStart = document.getElementById(
      'notifications-pref-silent-hours-start',
    ) as HTMLInputElement;
    const silentHoursEnd = document.getElementById(
      'notifications-pref-silent-hours-end',
    ) as HTMLInputElement;
    const unreadByDefault = document.getElementById(
      'notifications-pref-unread-by-default',
    ) as HTMLInputElement;
    const silentUnread = document.getElementById(
      'notifications-pref-silent-unread',
    ) as HTMLInputElement;
    expect(enabled.checked).toBe(true);
    expect(system.checked).toBe(true);
    expect(plugin.checked).toBe(false);
    expect(silent.checked).toBe(false);
    expect(duration.value).toBe('15');
    expect(silentHoursEnabled.checked).toBe(true);
    expect(silentHoursStart.value).toBe('23:00');
    expect(silentHoursEnd.value).toBe('06:30');
    expect(unreadByDefault.checked).toBe(false);
    expect(silentUnread.checked).toBe(false);

    enabled.checked = false;
    system.checked = false;
    plugin.checked = true;
    silent.checked = true;
    duration.value = '30';
    silentHoursEnabled.checked = false;
    silentHoursStart.value = '22:15';
    silentHoursEnd.value = '07:45';
    unreadByDefault.checked = true;
    silentUnread.checked = true;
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
          '"notifications":{"enabled":false,"taskComplete":true,"taskError":true,"system":false,"plugin":true,"silent":true,"durationSec":30,"silentHours":{"enabled":false,"start":"22:15","end":"07:45"},"unreadPolicy":{"byDefault":true,"silentUnread":true}}',
        ),
      }),
    );
    expect(document.getElementById('notifications-pref-save')?.textContent).toBe(
      '保存偏好',
    );
    expect(document.getElementById('notifications-body')).not.toBeNull();
  });

  it('通知聚合时长非法时阻止保存并提示错误', async () => {
    const duration = document.getElementById(
      'notifications-pref-duration',
    ) as HTMLInputElement;
    duration.value = '0';
    fetchMock.mockClear();
    const form = document.getElementById(
      'notifications-pref-form',
    ) as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/settings',
      expect.objectContaining({ method: 'PUT' }),
    );
    const error = document.getElementById('notifications-pref-error');
    expect(error?.hidden).toBe(false);
    expect(error?.textContent).toContain('聚合时长');
    duration.value = '30';
  });

  it('静默时段时间非法时阻止保存并提示错误', async () => {
    const start = document.getElementById(
      'notifications-pref-silent-hours-start',
    ) as HTMLInputElement;
    start.value = '25:00';
    fetchMock.mockClear();
    const form = document.getElementById(
      'notifications-pref-form',
    ) as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/settings',
      expect.objectContaining({ method: 'PUT' }),
    );
    const error = document.getElementById('notifications-pref-error');
    expect(error?.hidden).toBe(false);
    expect(error?.textContent).toContain('静默时段');
    start.value = '22:15';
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

  it('回填并保存 Tracker 黑名单与探测选项', async () => {
    document
      .querySelector<HTMLButtonElement>('.tab[data-tab="settings"]')
      ?.click();
    await flush();
    expect(
      (document.getElementById('tracker-blacklist') as HTMLTextAreaElement)
        .value,
    ).toBe('http://blocked.example/announce');
    expect(
      (document.getElementById('tracker-source') as HTMLInputElement).value,
    ).toBe('https://example.com/trackers.txt');
    expect(
      (document.getElementById('tracker-probe-enabled') as HTMLInputElement)
        .checked,
    ).toBe(false);
    expect(
      (document.getElementById('tracker-auto-sync-hours') as HTMLInputElement)
        .value,
    ).toBe('12');
    expect(
      (document.getElementById(
        'tracker-min-success-rate',
      ) as HTMLInputElement).value,
    ).toBe('0.8');

    const form = document.getElementById('settings-form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/settings',
      expect.objectContaining({
        method: 'PUT',
        body: expect.stringContaining(
          '"blacklist":["http://blocked.example/announce"]',
        ),
      }),
    );
  });

  it('回填并保存下载调优参数并支持应用建议', async () => {
    document
      .querySelector<HTMLButtonElement>('.tab[data-tab="settings"]')
      ?.click();
    await flush();
    expect(
      (
        document.getElementById(
          'tuning-max-concurrent-downloads',
        ) as HTMLInputElement
      ).value,
    ).toBe('8');
    expect(
      document.querySelectorAll(
        '#tuning-recommendation .recommendation-item',
      ),
    ).toHaveLength(1);

    (document.getElementById('tuning-split') as HTMLInputElement).value = '6';
    const form = document.getElementById('tuning-form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/settings/tuning',
      expect.objectContaining({
        method: 'PUT',
        body: expect.stringContaining('"split":6'),
      }),
    );

    document
      .querySelector<HTMLButtonElement>(
        '#tuning-recommendation .recommendation-item button',
      )
      ?.click();
    await flush();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/settings/tuning',
      expect.objectContaining({
        method: 'PUT',
        body: expect.stringContaining('"seedRatio":1'),
      }),
    );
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

  it('取消媒体任务先确认，取消不请求、确认后只请求一次', async () => {
    document
      .querySelector<HTMLButtonElement>('.tab[data-tab="media"]')
      ?.click();
    await flush();
    fetchMock.mockClear();
    const cancelButton = document.querySelector<HTMLButtonElement>(
      '#media-list button[data-action="cancel"]',
    );
    expect(cancelButton).not.toBeNull();

    cancelButton?.click();
    await flush();
    expect(document.getElementById('modal')?.hidden).toBe(false);
    expect(document.getElementById('modal-body')?.textContent).toContain(
      'video.mp4',
    );
    const cancelActions = document.querySelectorAll<HTMLButtonElement>(
      '#modal-actions button',
    );
    cancelActions[0]?.click();
    await flush();
    const cancelledCalls = () =>
      fetchMock.mock.calls.filter(
        (call) => String(call[0]) === '/api/media/media-1/cancel',
      );
    expect(cancelledCalls()).toHaveLength(0);

    cancelButton?.click();
    await flush();
    const confirmActions = document.querySelectorAll<HTMLButtonElement>(
      '#modal-actions button',
    );
    confirmActions[confirmActions.length - 1]?.click();
    await flush();
    expect(cancelledCalls()).toHaveLength(1);
  });

  it('批量移除与批量删除确认包含所选数量', async () => {
    document
      .querySelector<HTMLButtonElement>('.tab[data-tab="download"]')
      ?.click();
    await flush();
    const checkbox = document.querySelector<HTMLInputElement>(
      '#tasks-body input[data-select-gid]',
    );
    expect(checkbox).not.toBeNull();
    if (checkbox) {
      checkbox.checked = true;
      checkbox.dispatchEvent(new Event('change', { bubbles: true }));
    }
    fetchMock.mockClear();

    document.getElementById('batch-remove')?.click();
    await flush();
    expect(document.getElementById('modal-body')?.textContent).toContain(
      '1 个任务',
    );
    expect(document.getElementById('modal-body')?.textContent).toContain(
      '保留',
    );
    const removeActions = document.querySelectorAll<HTMLButtonElement>(
      '#modal-actions button',
    );
    removeActions[0]?.click();
    await flush();
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/tasks/batch/remove',
      expect.anything(),
    );

    document.getElementById('batch-delete-files')?.click();
    await flush();
    expect(document.getElementById('modal-body')?.textContent).toContain(
      '1 个任务',
    );
    expect(document.getElementById('modal-body')?.textContent).toContain(
      '本地文件',
    );
    const deleteActions = document.querySelectorAll<HTMLButtonElement>(
      '#modal-actions button',
    );
    deleteActions[0]?.click();
    await flush();
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/tasks/batch/delete-files',
      expect.anything(),
    );
  });

  it('清理已停止任务确认包含数量与文件保留说明', async () => {
    const stopped = document.getElementById('stat-stopped');
    expect(stopped).not.toBeNull();
    if (stopped) {
      stopped.textContent = '3';
    }
    document.getElementById('clear-stopped')?.click();
    await flush();
    const message = document.getElementById('modal-body')?.textContent || '';
    expect(message).toContain('3 个');
    expect(message).toContain('保留');
    const actions = document.querySelectorAll<HTMLButtonElement>(
      '#modal-actions button',
    );
    actions[0]?.click();
    await flush();
    expect(document.getElementById('modal')?.hidden).toBe(true);
  });

  it('子路径挂载时 API 请求自动补前缀', async () => {
    window.history.replaceState({}, '', '/yuna/');
    fetchMock.mockClear();
    const api = (
      window as unknown as {
        YunaApi: { authStatus: () => Promise<unknown> };
      }
    ).YunaApi;
    await api.authStatus();
    expect(fetchMock).toHaveBeenCalledWith(
      '/yuna/api/auth/status',
      expect.anything(),
    );
    window.history.replaceState({}, '', '/');
  });
});
