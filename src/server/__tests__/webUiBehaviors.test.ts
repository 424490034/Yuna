/**
 * @jest-environment jsdom
 */
import { createRequire } from 'node:module';
import type { TaskDto } from '../core/types';

/** 以 CommonJS 方式加载 Web 脚本 */
const requireWeb = createRequire(__filename);

/** Web UI 纯函数与 DOM 构建接口 */
interface WebUiShape {
  /** 格式化字节 */
  formatBytes: (value: unknown) => string;
  /** 格式化速度 */
  formatSpeed: (value: unknown) => string;
  /** 格式化百分比 */
  formatPercent: (value: unknown) => string;
  /** 格式化时间 */
  formatTime: (value: unknown) => string;
  /** 字节转兆字节 */
  bytesToMegabytes: (value: unknown) => number;
  /** 兆字节转字节 */
  megabytesToBytes: (value: unknown) => number;
  /** 状态文本 */
  statusText: (status: string) => string;
  /** 历史状态文本 */
  historyStatusText: (status: string) => string;
  /** 通知级别文本 */
  notificationSeverityText: (severity: string) => string;
  /** 插件签名文本 */
  pluginSignatureText: (status: string) => string;
  /** 媒体状态文本 */
  mediaStatusText: (status: string) => string;
  /** 是否终态 */
  isStoppedStatus: (status: string) => boolean;
  /** 状态徽标样式 */
  statusBadgeClass: (status: string) => string;
  /** 创建元素 */
  el: (tag: string, className?: string, text?: string) => HTMLElement;
  /** 创建徽标 */
  badge: (text: string, className?: string) => HTMLElement;
  /** 创建操作按钮 */
  actionButton: (
    label: string,
    className: string,
    action: string,
    gid: string,
    extra?: Record<string, string>,
  ) => HTMLButtonElement;
  /** 显示错误 */
  showError: (element: HTMLElement | null, message: string) => void;
  /** 清空错误 */
  clearError: (element: HTMLElement | null) => void;
  /** 设置状态 */
  setStatus: (
    element: HTMLElement | null,
    textElement: HTMLElement | null,
    kind: string,
    text: string,
  ) => void;
  /** 渲染统计 */
  renderStats: (
    elements: Record<string, HTMLElement>,
    stats?: Record<string, unknown>,
  ) => void;
  /** 构建进度条 */
  buildProgress: (task: TaskDto) => HTMLElement;
  /** 构建任务行 */
  buildTaskRow: (task: TaskDto, selected: boolean) => HTMLTableRowElement;
  /** 渲染任务列表 */
  renderTasks: (
    elements: { tbody: HTMLElement; empty: HTMLElement; table: HTMLElement },
    tasks: unknown,
    selected?: Set<string>,
  ) => void;
  /** 读取文件为 base64 */
  readFileBase64: (file: File) => Promise<string>;
}

/** 加载 Web UI 脚本并读取导出 */
const loadUi = (): WebUiShape => {
  requireWeb('../web/ui.js');
  return (window as unknown as { YunaUi: WebUiShape }).YunaUi;
};

/** 示例任务 */
const createTask = (overrides: Partial<TaskDto> = {}): TaskDto => ({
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
  isBt: false,
  metadataReady: true,
  errorCode: '',
  errorMessage: '',
  files: [],
  ...overrides,
});

/**
 * 读取按钮操作标识
 * @param container 操作容器
 * @returns 操作标识列表
 */
const actionsOf = (container: HTMLElement): string[] =>
  Array.from(container.querySelectorAll<HTMLButtonElement>('button[data-action]')).map(
    (button) => button.dataset.action || '',
  );

describe('web ui helpers', () => {
  const ui = loadUi();

  it('非法容量的字节、速度与百分比格式化', () => {
    expect(ui.formatBytes(-1)).toBe('0 B');
    expect(ui.formatBytes(Number.NaN)).toBe('0 B');
    expect(ui.formatBytes('abc')).toBe('0 B');
    expect(ui.formatBytes(1024 ** 4)).toBe('1.0 TB');
    expect(ui.formatSpeed(0)).toBe('0 B/s');
    expect(ui.formatPercent(undefined)).toBe('--');
    expect(ui.formatPercent(Number.NaN)).toBe('--');
    expect(ui.formatPercent(12.345)).toBe('12.3%');
  });

  it('时间与容量换算的边界处理', () => {
    expect(ui.formatTime(0)).toBe('--');
    expect(ui.formatTime(-10)).toBe('--');
    expect(ui.formatTime(Number.NaN)).toBe('--');
    expect(ui.formatTime(1700000000000)).toBe(
      new Date(1700000000000).toLocaleString(),
    );
    expect(ui.bytesToMegabytes(Number.NaN)).toBe(0);
    expect(ui.bytesToMegabytes(1536)).toBe(0);
    expect(ui.megabytesToBytes(-1)).toBe(0);
    expect(ui.megabytesToBytes(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('未知状态回退原始值', () => {
    expect(ui.statusText('unknown')).toBe('unknown');
    expect(ui.statusText('')).toBe('未知');
    expect(ui.historyStatusText('active')).toBe('下载中');
    expect(ui.notificationSeverityText('warning')).toBe('警告');
    expect(ui.notificationSeverityText('custom')).toBe('custom');
    expect(ui.pluginSignatureText('verified')).toBe('签名已验证');
    expect(ui.pluginSignatureText('')).toBe('未知');
    expect(ui.mediaStatusText('merging')).toBe('合并中');
    expect(ui.mediaStatusText('custom')).toBe('custom');
  });

  it('徽标样式覆盖做种与等待状态', () => {
    expect(ui.statusBadgeClass('seeding')).toBe('badge badge--ok');
    expect(ui.statusBadgeClass('failed')).toBe('badge badge--error');
    expect(ui.statusBadgeClass('paused')).toBe('badge badge--warn');
    expect(ui.statusBadgeClass('queued')).toBe('badge badge--warn');
    expect(ui.statusBadgeClass('unknown')).toBe('badge');
  });

  it('元素与操作按钮写入数据属性', () => {
    const span = ui.el('span', 'tag', 'hello');
    expect(span.tagName).toBe('SPAN');
    expect(span.className).toBe('tag');
    expect(span.textContent).toBe('hello');

    const badge = ui.badge('已完成', 'badge badge--ok');
    expect(badge.textContent).toBe('已完成');
    expect(badge.className).toBe('badge badge--ok');

    const button = ui.actionButton('重试', 'button--ghost', 'readd', 'gid-1', {
      mode: 'retry',
    });
    expect(button.type).toBe('button');
    expect(button.dataset.action).toBe('readd');
    expect(button.dataset.gid).toBe('gid-1');
    expect(button.dataset.mode).toBe('retry');
  });

  it('操作按钮缺少 gid 时不写入任务标识', () => {
    const button = ui.actionButton('详情', 'button--ghost', 'inspector', '');
    expect(button.type).toBe('button');
    expect(button.dataset.action).toBe('inspector');
    expect(button.dataset.gid).toBeUndefined();
  });

  it('错误与状态写入对空元素安全', () => {
    const error = document.createElement('div');
    ui.showError(error, '出错了');
    expect(error.hidden).toBe(false);
    expect(error.textContent).toBe('出错了');
    ui.clearError(error);
    expect(error.hidden).toBe(true);
    expect(error.textContent).toBe('');

    expect(() => ui.showError(null, 'x')).not.toThrow();
    expect(() => ui.clearError(null)).not.toThrow();

    const status = document.createElement('div');
    const text = document.createElement('span');
    ui.setStatus(status, text, 'warn', '需要令牌');
    expect(status.className).toBe('status status--warn');
    expect(text.textContent).toBe('需要令牌');
    expect(() => ui.setStatus(null, null, 'ok', 'x')).not.toThrow();
  });

  it('渲染统计时对缺省字段兜底', () => {
    const elements = {
      statDownload: document.createElement('span'),
      statUpload: document.createElement('span'),
      statActive: document.createElement('span'),
      statWaiting: document.createElement('span'),
      statStopped: document.createElement('span'),
    };
    ui.renderStats(elements);
    expect(elements.statDownload.textContent).toBe('0 B/s');
    expect(elements.statActive.textContent).toBe('0');

    ui.renderStats(elements, {
      downloadSpeed: 1024,
      uploadSpeed: 2048,
      numActive: 2,
      numWaiting: 3,
      numStopped: 4,
    });
    expect(elements.statDownload.textContent).toBe('1.0 KB/s');
    expect(elements.statUpload.textContent).toBe('2.0 KB/s');
    expect(elements.statWaiting.textContent).toBe('3');
    expect(elements.statStopped.textContent).toBe('4');
  });

  it('进度条宽度限制在 0 到 100', () => {
    const high = ui.buildProgress(createTask({ progress: 150 }));
    const highBar = high.querySelector<HTMLElement>('.progress__bar');
    expect(highBar?.style.width).toBe('100%');
    expect(high.textContent).toContain('150.0%');

    const negative = ui.buildProgress(createTask({ progress: -20 }));
    const negativeBar = negative.querySelector<HTMLElement>('.progress__bar');
    expect(negativeBar?.style.width).toBe('0%');

    const missing = ui.buildProgress(
      createTask({ progress: null as unknown as number }),
    );
    expect(missing.querySelector<HTMLElement>('.progress__bar')?.style.width).toBe(
      '0%',
    );
    expect(missing.textContent).toContain('--');
  });

  it('任务操作随状态与类型变化', () => {
    const paused = ui.buildTaskRow(createTask({ status: 'paused' }), false);
    expect(actionsOf(paused)).toContain('resume');
    expect(actionsOf(paused)).not.toContain('pause');
    expect(actionsOf(paused)).not.toContain('readd');

    const active = ui.buildTaskRow(
      createTask({ status: 'active', isBt: true }),
      false,
    );
    expect(actionsOf(active)).toContain('pause');
    expect(actionsOf(active)).toContain('select-files');
    expect(actionsOf(active)).not.toContain('readd');

    const stopped = ui.buildTaskRow(createTask({ status: 'complete' }), false);
    expect(actionsOf(stopped)).not.toContain('pause');
    expect(actionsOf(stopped)).toContain('readd');
    const readd = stopped.querySelector<HTMLButtonElement>(
      'button[data-action="readd"]',
    );
    expect(readd?.dataset.mode).toBe('retry');
  });

  it('任务行标记元数据未就绪与空容量', () => {
    const row = ui.buildTaskRow(
      createTask({ isBt: true, metadataReady: false, totalLength: 0 }),
      false,
    );
    expect(row.textContent).toContain('元数据未就绪');
    const sizeCell = row.querySelector<HTMLElement>('.cell-size');
    expect(sizeCell?.textContent).toBe('-');
    const checkbox = row.querySelector<HTMLInputElement>('input[data-select-gid]');
    expect(checkbox?.checked).toBe(false);
  });

  it('渲染任务列表切换空态并回填选中状态', () => {
    const tbody = document.createElement('tbody');
    const empty = document.createElement('div');
    const table = document.createElement('table');

    ui.renderTasks({ tbody, empty, table }, [createTask()], new Set(['0123456789abcdef']));
    expect(empty.hidden).toBe(true);
    expect(table.hidden).toBe(false);
    expect(tbody.querySelectorAll('tr')).toHaveLength(1);
    expect(tbody.querySelector<HTMLInputElement>('input[data-select-gid]')?.checked).toBe(
      true,
    );

    ui.renderTasks({ tbody, empty, table }, []);
    expect(empty.hidden).toBe(false);
    expect(table.hidden).toBe(true);
    expect(tbody.childElementCount).toBe(0);

    ui.renderTasks({ tbody, empty, table }, null);
    expect(empty.hidden).toBe(false);
    expect(table.hidden).toBe(true);
  });

  it('读取文件并去除 base64 前缀', async () => {
    const file = new File(['hello'], 'a.txt', { type: 'text/plain' });
    await expect(ui.readFileBase64(file)).resolves.toBe('aGVsbG8=');
  });

  it('读取结果不含逗号时原样返回', async () => {
    /** 原始 FileReader 构造 */
    const OriginalReader = window.FileReader;
    /** 无前缀读取器 */
    const rawReader = {
      onerror: null as (() => void) | null,
      onload: null as (() => void) | null,
      result: 'raw-base64',
      readAsDataURL: () => {
        rawReader.onload?.();
      },
    };
    (window as unknown as { FileReader: unknown }).FileReader = jest.fn(
      () => rawReader,
    );

    try {
      await expect(
        ui.readFileBase64(new File(['x'], 'a.txt', { type: 'text/plain' })),
      ).resolves.toBe('raw-base64');
    } finally {
      window.FileReader = OriginalReader;
    }
  });

  it('读取文件失败时返回错误', async () => {
    /** 原始 FileReader 构造 */
    const OriginalReader = window.FileReader;
    /** 失败读取器 */
    const failingReader = {
      onerror: null as (() => void) | null,
      onload: null as (() => void) | null,
      readAsDataURL: () => {
        failingReader.onerror?.();
      },
    };
    (window as unknown as { FileReader: unknown }).FileReader = jest.fn(
      () => failingReader,
    );

    try {
      await expect(
        ui.readFileBase64(new File(['x'], 'a.txt', { type: 'text/plain' })),
      ).rejects.toThrow('读取文件失败');
    } finally {
      window.FileReader = OriginalReader;
    }
  });
});
