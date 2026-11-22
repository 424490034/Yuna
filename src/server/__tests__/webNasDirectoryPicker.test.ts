/**
 * @jest-environment jsdom
 */
import { createRequire } from 'node:module';

/** 通过 CommonJS 方式加载 Web 脚本 */
const requireWeb = createRequire(__filename);

/** 根目录路径 */
const rootPath = '/volume1/downloads';

/** 构造成功响应 */
const okResponse = (body: unknown) => ({
  ok: true,
  status: 200,
  text: async () => JSON.stringify(body),
});

/** 构造失败响应 */
const errorResponse = (status: number, code: string, message: string) => ({
  ok: false,
  status,
  text: async () => JSON.stringify({ error: { code, message } }),
});

/** 等待微任务队列清空 */
const flush = async (): Promise<void> => {
  for (let index = 0; index < 20; index += 1) {
    await Promise.resolve();
  }
};

/** 目录选择器接口 */
interface DirectoryPicker {
  openDirectoryPicker(
    context: { api: { request: (path: string) => Promise<unknown> } },
    options: {
      initialPath?: string;
      onSelect?: (path: string) => void;
    },
  ): void;
}

/** 当前测试使用的 NAS 状态响应器 */
let statusResponder: () => Promise<unknown>;

/** 构造 NAS 目录浏览响应 */
const nasBrowseResponse = (url: string) => {
  const parsed = new URL(url, 'http://localhost');
  const current = parsed.searchParams.get('path') || '';
  return okResponse({
    path: current,
    roots: [{ name: 'downloads', path: rootPath }],
    listing: {
      path: current,
      parentPath: null,
      breadcrumbs: current ? [{ name: 'downloads', path: current }] : [],
      entries: current
        ? []
        : [
            {
              name: 'downloads',
              path: rootPath,
              kind: 'directory',
            },
          ],
      truncated: false,
    },
  });
};

/** 构造文件系统目录浏览响应 */
const settingsDirectoriesResponse = () =>
  okResponse({
    listing: {
      path: '/downloads',
      parentPath: null,
      breadcrumbs: [{ name: 'downloads', path: '/downloads' }],
      entries: [],
      truncated: false,
    },
    roots: [{ name: 'downloads', path: '/downloads' }],
  });

describe('Web UI NAS 目录选择', () => {
  const fetchMock = jest.fn(async (input: unknown) => {
    const url = String(input);
    if (url.includes('/api/nas/status')) {
      return statusResponder();
    }
    if (url.includes('/api/nas/browse')) {
      return nasBrowseResponse(url);
    }
    if (url.includes('/api/settings/directories')) {
      return settingsDirectoriesResponse();
    }
    return okResponse({});
  });

  beforeAll(() => {
    (window as unknown as { fetch: unknown }).fetch = fetchMock;
  });

  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = `
      <div id="modal" class="modal" hidden>
        <div id="modal-backdrop" class="modal__backdrop"></div>
        <div class="modal__panel" role="dialog">
          <div class="modal__head">
            <h3 id="modal-title"></h3>
            <button id="modal-close" type="button"></button>
          </div>
          <div id="modal-body" class="modal__body"></div>
          <div id="modal-actions" class="modal__actions"></div>
        </div>
      </div>
    `;
    fetchMock.mockClear();
    statusResponder = async () => okResponse({ mode: 'nas', roots: [rootPath] });
    requireWeb('../web/api.js');
    requireWeb('../web/ui.js');
    requireWeb('../web/dialogs.js');
  });

  /** 打开目录选择器并等待初始化完成 */
  const openPicker = async () => {
    const api = (window as unknown as { YunaApi: DirectoryPickerContextApi })
      .YunaApi;
    const dialogs = (
      window as unknown as { YunaDialogs: DirectoryPicker }
    ).YunaDialogs;
    const onSelect = jest.fn();
    dialogs.openDirectoryPicker({ api }, { initialPath: '', onSelect });
    await flush();
    return { onSelect };
  };

  /** 判断是否请求过指定接口 */
  const requested = (fragment: string) =>
    fetchMock.mock.calls.some(([input]) => String(input).includes(fragment));

  /** 按文本查找按钮 */
  const findButton = (label: string) =>
    Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      (button) => button.textContent === label,
    );

  it('NAS 模式使用 /api/nas/browse 完成目录选择', async () => {
    const { onSelect } = await openPicker();
    expect(requested('/api/nas/status')).toBe(true);
    expect(requested('/api/nas/browse')).toBe(true);
    expect(requested('/api/settings/directories')).toBe(false);

    const rootButton = document.querySelector<HTMLButtonElement>(
      '.directory__roots button',
    );
    expect(rootButton?.textContent).toBe('downloads');
    rootButton?.click();
    await flush();
    expect(
      requested(`/api/nas/browse?path=${encodeURIComponent(rootPath)}`),
    ).toBe(true);

    const selectButton = findButton('选择此目录');
    expect(selectButton?.disabled).toBe(false);
    selectButton?.click();
    expect(onSelect).toHaveBeenCalledWith(rootPath);
  });

  const statusFailureCases: Array<readonly [string, () => unknown]> = [
    ['500', () => errorResponse(500, 'INTERNAL_ERROR', '服务器内部错误')],
    ['403', () => errorResponse(403, 'FORBIDDEN', '无访问权限')],
    ['404 未知错误码', () => errorResponse(404, 'PROXY_NOT_FOUND', '未找到')],
    [
      '网络错误',
      () => {
        throw new TypeError('Failed to fetch');
      },
    ],
  ];

  it.each(statusFailureCases)(
    'NAS 状态返回 %s 时保持 NAS 边界并提供重试',
    async (_label, responder) => {
      statusResponder = async () => responder();
      await openPicker();

      expect(requested('/api/nas/status')).toBe(true);
      expect(requested('/api/nas/browse')).toBe(false);
      expect(requested('/api/settings/directories')).toBe(false);

      const errorNode = document.querySelector<HTMLElement>('.directory .alert');
      expect(errorNode?.hidden).toBe(false);
      expect(errorNode?.textContent).toContain('无法确认 NAS 模式');

      const retryButton = findButton('重试');
      expect(retryButton?.hidden).toBe(false);
      expect(retryButton?.disabled).toBe(false);

      statusResponder = async () =>
        okResponse({ mode: 'nas', roots: [rootPath] });
      retryButton?.click();
      await flush();

      expect(requested('/api/nas/browse')).toBe(true);
      expect(requested('/api/settings/directories')).toBe(false);
    },
  );

  it('NAS 状态 404 视为显式非 NAS 并回退文件系统目录', async () => {
    statusResponder = async () =>
      errorResponse(404, 'NOT_FOUND', '接口不存在');
    await openPicker();

    expect(requested('/api/settings/directories')).toBe(true);
    expect(requested('/api/nas/browse')).toBe(false);
    expect(
      document.querySelector<HTMLElement>('.directory .alert')?.hidden,
    ).toBe(true);
  });

  it('NAS 状态显式返回非 NAS 模式时使用文件系统目录', async () => {
    statusResponder = async () => okResponse({ mode: 'operator' });
    await openPicker();

    expect(requested('/api/settings/directories')).toBe(true);
    expect(requested('/api/nas/browse')).toBe(false);
  });

  it('NAS 状态缺少模式字段时失败关闭', async () => {
    statusResponder = async () => okResponse({});
    await openPicker();

    expect(requested('/api/settings/directories')).toBe(false);
    expect(requested('/api/nas/browse')).toBe(false);
    expect(
      document.querySelector<HTMLElement>('.directory .alert')?.textContent,
    ).toContain('无法确认 NAS 模式');
  });
});

/** 目录选择器上下文 API */
interface DirectoryPickerContextApi {
  /** 请求方法 */
  request: (path: string) => Promise<unknown>;
}
