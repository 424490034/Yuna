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
  formatBytes: (value: number) => string;
  /** 格式化速度 */
  formatSpeed: (value: number) => string;
  /** 格式化百分比 */
  formatPercent: (value: number | null) => string;
  /** 字节转兆字节 */
  bytesToMegabytes: (value: number) => number;
  /** 兆字节转字节 */
  megabytesToBytes: (value: number) => number;
  /** 历史状态文本 */
  historyStatusText: (status: string) => string;
  /** 通知分类文本 */
  notificationCategoryText: (category: string) => string;
  /** 状态徽标样式 */
  statusBadgeClass: (status: string) => string;
  /** 是否终态 */
  isStoppedStatus: (status: string) => boolean;
  /** 构建任务行 */
  buildTaskRow: (task: TaskDto, selected: boolean) => HTMLTableRowElement;
}

/** 加载 Web UI 脚本并读取导出 */
const loadUi = (): WebUiShape => {
  requireWeb('../web/ui.js');
  return (window as unknown as { YunaUi: WebUiShape }).YunaUi;
};

/** 测试任务 */
const sampleTask: TaskDto = {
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

describe('web ui helpers', () => {
  const ui = loadUi();

  it('格式化容量、速度与百分比', () => {
    expect(ui.formatBytes(0)).toBe('0 B');
    expect(ui.formatBytes(2048)).toBe('2.0 KB');
    expect(ui.formatSpeed(1024)).toBe('1.0 KB/s');
    expect(ui.formatPercent(50)).toBe('50.0%');
    expect(ui.formatPercent(null)).toBe('--');
  });

  it('换算 MB 与字节', () => {
    expect(ui.bytesToMegabytes(2 * 1024 * 1024)).toBe(2);
    expect(ui.megabytesToBytes(1.5)).toBe(1572864);
    expect(ui.bytesToMegabytes(0)).toBe(0);
    expect(ui.megabytesToBytes(0)).toBe(0);
  });

  it('映射状态、分类与徽标样式', () => {
    expect(ui.historyStatusText('complete')).toBe('已完成');
    expect(ui.notificationCategoryText('task-error')).toBe('任务失败');
    expect(ui.notificationCategoryText('plugin')).toBe('插件');
    expect(ui.statusBadgeClass('error')).toBe('badge badge--error');
    expect(ui.statusBadgeClass('active')).toBe('badge badge--ok');
    expect(ui.isStoppedStatus('complete')).toBe(true);
    expect(ui.isStoppedStatus('active')).toBe(false);
  });

  it('构建任务行并保留选择状态', () => {
    const row = ui.buildTaskRow(sampleTask, true);
    expect(row).toBeInstanceOf(HTMLTableRowElement);
    expect(row.dataset.gid).toBe(sampleTask.gid);
    expect(row.textContent).toContain('demo.zip');
    expect(row.textContent).toContain('下载中');
    expect(row.textContent).toContain('1.0 KB / 2.0 KB');
    const checkbox = row.querySelector<HTMLInputElement>('input[data-select-gid]');
    expect(checkbox?.checked).toBe(true);
    const actions = Array.from(row.querySelectorAll('button[data-action]')).map(
      (button) => (button as HTMLButtonElement).dataset.action,
    );
    expect(actions).toEqual(
      expect.arrayContaining(['pause', 'select-files', 'remove', 'delete-files']),
    );
  });
});
