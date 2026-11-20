/**
 * @jest-environment jsdom
 */
import { createRequire } from 'node:module';

/** 以 CommonJS 方式加载 Web 脚本 */
const requireWeb = createRequire(__filename);

/** Web UI 状态辅助接口 */
interface WebUiShape {
  /** 冲突原因文本 */
  conflictReasonText: (reason: string) => string;
  /** 规范化 base64 */
  normalizeBase64: (raw: unknown) => string;
  /** 读取文件为 base64 */
  readFileBase64: (file: File) => Promise<string>;
  /** 切换加载态 */
  setLoading: (element: HTMLElement | null, loading: boolean, text?: string) => void;
  /** 渲染空态 */
  renderEmpty: (element: HTMLElement | null, visible: boolean, text?: string) => void;
  /** 记录操作结果 */
  recordResult: (scope: string, ok: boolean, detail?: string) => void;
}

/**
 * 加载 Web UI 脚本并读取导出
 * @returns Web UI 接口
 */
const loadUi = (): WebUiShape => {
  requireWeb('../web/ui.js');
  return (window as unknown as { YunaUi: WebUiShape }).YunaUi;
};

/** 操作结果记录接口 */
interface ResultEntry {
  scope: string;
  ok: boolean;
  detail: string;
  time: number;
}

/**
 * 构造无前缀读取器
 * @param result 读取结果
 * @returns 读取器
 */
const createReader = (result: unknown) => {
  const reader = {
    onerror: null as (() => void) | null,
    onload: null as (() => void) | null,
    result,
    readAsDataURL: () => {
      reader.onload?.();
    },
  };
  return reader;
};

describe('web ui 状态与边界', () => {
  const ui = loadUi();

  beforeEach(() => {
    (window as unknown as { YunaUiResults?: ResultEntry[] }).YunaUiResults = [];
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('冲突原因已知、未知与空值分别映射', () => {
    expect(ui.conflictReasonText('active-info-hash')).toBe('同一种子任务已存在');
    expect(ui.conflictReasonText('selection-mismatch')).toBe(
      '同一任务已存在但文件选择不同',
    );
    expect(ui.conflictReasonText('existing-files')).toBe(
      '目标目录已存在同名文件',
    );
    expect(ui.conflictReasonText('unexpected-reason')).toBe('unexpected-reason');
    expect(ui.conflictReasonText('')).toBe('冲突原因未知');
  });

  it('base64 规范化处理前缀、空白与空内容', () => {
    expect(ui.normalizeBase64('data:text/plain;base64,aGVsbG8=')).toBe(
      'aGVsbG8=',
    );
    expect(ui.normalizeBase64('  aGVsbG8=  ')).toBe('aGVsbG8=');
    expect(ui.normalizeBase64('aGVs bG8=')).toBe('aGVs bG8=');
    expect(() => ui.normalizeBase64('')).toThrow('文件内容为空');
    expect(() => ui.normalizeBase64('   ')).toThrow('文件内容为空');
  });

  it('base64 规范化拒绝非法数据地址与非法字符', () => {
    expect(() => ui.normalizeBase64('data:text/plain,abc')).toThrow(
      '文件内容不是有效的 base64',
    );
    expect(() => ui.normalizeBase64('data:text/plain;base64,')).toThrow(
      '文件内容为空',
    );
    expect(() => ui.normalizeBase64('data:text/plain;base64,a***')).toThrow(
      '文件内容不是有效的 base64',
    );
    expect(() => ui.normalizeBase64('data:text/plain;base64,abc')).toThrow(
      '文件内容不是有效的 base64',
    );
  });

  it('空文件与空读取结果返回明确错误', async () => {
    await expect(
      ui.readFileBase64(new File([], 'empty.bin', { type: 'application/octet-stream' })),
    ).rejects.toThrow('文件内容为空');

    const OriginalReader = window.FileReader;
    (window as unknown as { FileReader: unknown }).FileReader = jest.fn(() =>
      createReader('data:text/plain;base64,'),
    );
    try {
      await expect(
        ui.readFileBase64(new File(['x'], 'a.txt', { type: 'text/plain' })),
      ).rejects.toThrow('文件内容为空');
    } finally {
      window.FileReader = OriginalReader;
    }
  });

  it('加载态、空态与结果记录可查询', () => {
    const target = document.createElement('div');
    ui.setLoading(target, true, '加载中…');
    expect(target.getAttribute('aria-busy')).toBe('true');
    expect(target.classList.contains('is-loading')).toBe(true);
    expect(target.textContent).toBe('加载中…');
    ui.setLoading(target, false);
    expect(target.getAttribute('aria-busy')).toBe('false');
    expect(target.classList.contains('is-loading')).toBe(false);

    const empty = document.createElement('div');
    empty.hidden = true;
    ui.renderEmpty(empty, true, '暂无任务');
    expect(empty.hidden).toBe(false);
    expect(empty.dataset.state).toBe('empty');
    expect(empty.textContent).toBe('暂无任务');
    ui.renderEmpty(empty, false);
    expect(empty.hidden).toBe(true);

    ui.recordResult('refreshAll', true, '');
    ui.recordResult('refreshAll', false, 'boom');
    const results = (window as unknown as { YunaUiResults: ResultEntry[] })
      .YunaUiResults;
    expect(results).toHaveLength(2);
    expect(results[0].ok).toBe(true);
    expect(results[1]).toMatchObject({ ok: false, detail: 'boom' });
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining('refreshAll failed'),
    );
  });
});
