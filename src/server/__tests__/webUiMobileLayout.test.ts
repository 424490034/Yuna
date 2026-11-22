/**
 * @jest-environment jsdom
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { TaskDto } from '../core/types';

/** Web 静态目录 */
const webDir = path.join(__dirname, '..', 'web');
/** 以 CommonJS 方式加载 Web 脚本 */
const requireWeb = createRequire(__filename);

/**
 * 读取 Web 静态文件
 * @param name 文件名
 * @returns 文件内容
 */
const readWebFile = (name: string): string =>
  fs.readFileSync(path.join(webDir, name), 'utf8');

/** Web UI 动态构建接口 */
interface WebUiShape {
  /** 构建任务行 */
  buildTaskRow: (task: TaskDto, selected: boolean) => HTMLTableRowElement;
}

/**
 * 载入页面主体结构
 */
const loadBody = (): void => {
  const html = readWebFile('index.html');
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  document.body.innerHTML = bodyMatch ? bodyMatch[1] : '';
};

/**
 * 加载 Web UI 脚本并读取导出
 * @returns Web UI 接口
 */
const loadUi = (): WebUiShape => {
  requireWeb('../web/ui.js');
  return (window as unknown as { YunaUi: WebUiShape }).YunaUi;
};

/** 示例任务 */
const createTask = (): TaskDto => ({
  gid: '0123456789abcdef',
  status: 'active',
  name: 'mobile-demo.zip',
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
});

describe('web ui 移动端断点与触摸目标', () => {
  /** 合并后的样式文本 */
  const css = [
    readWebFile('base.css'),
    readWebFile('components.css'),
    readWebFile('features.css'),
  ].join('\n');

  it('声明 720px、480px 与触屏指针断点', () => {
    expect(css).toContain('@media (max-width: 720px)');
    expect(css).toContain('@media (max-width: 480px)');
    expect(css).toContain('@media (pointer: coarse)');
    expect(css).toContain('@media (max-height: 520px)');
  });

  it('窄屏控件高度提升到 44px 触摸目标', () => {
    const base = readWebFile('base.css');
    expect(base).toContain('--touch-target: 44px');
    expect(base).toMatch(
      /@media \(max-width: 720px\)[\s\S]*?--control-height: var\(--touch-target\)/,
    );
    expect(base).toMatch(
      /@media \(max-width: 720px\)[\s\S]*?--control-height-lg: var\(--touch-target\)/,
    );
  });

  it('触屏按钮、表单与复选框具备统一触摸目标', () => {
    const components = readWebFile('components.css');
    expect(components).toMatch(
      /@media \(pointer: coarse\)[\s\S]*?button[^{]*\{[\s\S]*?min-height: var\(--touch-target\)/,
    );
    expect(components).toMatch(
      /@media \(pointer: coarse\)[\s\S]*?\.checkbox-row,[\s\S]*?min-height: var\(--touch-target\)/,
    );
    expect(components).toMatch(
      /\.cell-checkbox \{[\s\S]*?min-width: var\(--touch-target\)[\s\S]*?min-height: var\(--touch-target\)/,
    );
    expect(components).toMatch(
      /\.cell-checkbox \.row-checkbox \{[\s\S]*?width: 20px[\s\S]*?height: 20px/,
    );
  });

  it('锚点按钮采用行内弹性布局使触摸高度生效', () => {
    const components = readWebFile('components.css');
    expect(components).toMatch(
      /a\.button--ghost \{[\s\S]*?display: inline-flex[\s\S]*?align-items: center/,
    );
    expect(components).toMatch(
      /@media \(pointer: coarse\)[\s\S]*?a\.button--ghost \{[\s\S]*?min-height: var\(--touch-target\)/,
    );
  });

  it('窄屏导航、工具栏、批量栏与分页均可操作', () => {
    const features = readWebFile('features.css');
    expect(features).toMatch(/@media \(max-width: 480px\)[\s\S]*?\.tabs \{/);
    expect(features).toMatch(/@media \(max-width: 480px\)[\s\S]*?\.toolbar,/);
    expect(features).toMatch(/@media \(max-width: 480px\)[\s\S]*?\.batch-bar \{/);
    expect(features).toMatch(
      /@media \(max-width: 480px\)[\s\S]*?\.tasks-pagination \{/,
    );
    expect(features).toMatch(
      /@media \(max-width: 480px\)[\s\S]*?\.tasks-pagination button \{[\s\S]*?flex: 1 1 96px/,
    );
  });

  it('插件、媒体、历史与设置页在窄屏可堆叠阅读', () => {
    const features = readWebFile('features.css');
    expect(features).toMatch(
      /@media \(max-width: 480px\)[\s\S]*?\.record__head,[\s\S]*?\.plugin-card__head \{[\s\S]*?flex-direction: column/,
    );
    expect(features).toMatch(
      /@media \(max-width: 480px\)[\s\S]*?\.recommendation-item \{[\s\S]*?flex-direction: column/,
    );
    expect(features).toMatch(
      /@media \(max-width: 720px\)[\s\S]*?\.status-line \{[\s\S]*?grid-template-columns: 1fr/,
    );
    expect(features).toMatch(
      /@media \(max-width: 520px\)[\s\S]*?\.media-merge__columns \{[\s\S]*?grid-template-columns: minmax\(0, 1fr\)/,
    );
  });

  it('弹窗在窄屏与矮屏内可滚动且操作区不溢出', () => {
    const features = readWebFile('features.css');
    expect(features).toMatch(
      /\.modal__panel \{[\s\S]*?max-height: calc\(100dvh - 32px\)/,
    );
    expect(features).toMatch(/\.modal__body \{[\s\S]*?overflow: auto/);
    expect(features).toMatch(
      /@media \(max-width: 480px\)[\s\S]*?\.modal__actions \{[\s\S]*?flex-wrap: wrap/,
    );
    expect(features).toMatch(
      /@media \(max-height: 520px\)[\s\S]*?\.modal__panel \{[\s\S]*?max-height: calc\(100dvh - 8px\)/,
    );
  });

  it('表格在窄屏保留列语义并使用横向滚动', () => {
    const components = readWebFile('components.css');
    const features = readWebFile('features.css');
    expect(components).toMatch(
      /\.table-wrap \{[\s\S]*?overflow-x: auto/,
    );
    expect(components).toMatch(/\.tasks \{[\s\S]*?min-width: 720px/);
    expect(components).toMatch(
      /@media \(max-width: 720px\)[\s\S]*?\.tasks \{[\s\S]*?min-width: 640px/,
    );
    expect(components).toMatch(
      /@media \(max-width: 480px\)[\s\S]*?\.tasks \{[\s\S]*?min-width: 560px/,
    );
    expect(features).not.toMatch(/\.tasks (th|td)[^{]*\{[^}]*display:\s*none/);
  });
});

describe('web ui 移动端表格选择框结构', () => {
  beforeEach(loadBody);

  it('表头全选框由可点击标签包裹', () => {
    const label = document.querySelector(
      '#tasks-table th.cell-select label.cell-checkbox',
    );
    expect(label).not.toBeNull();
    expect(
      label?.querySelector<HTMLInputElement>('input#task-select-all'),
    ).not.toBeNull();
  });

  it('任务行选择框由可点击标签包裹并保留可读名称', () => {
    const ui = loadUi();
    const row = ui.buildTaskRow(createTask(), false);
    const label = row.querySelector<HTMLLabelElement>(
      'td.cell-select label.cell-checkbox',
    );
    const checkbox = label?.querySelector<HTMLInputElement>(
      'input[data-select-gid]',
    );
    expect(label).not.toBeNull();
    expect(checkbox?.checked).toBe(false);
    expect(checkbox?.getAttribute('aria-label')).toBe(
      '选择任务 mobile-demo.zip',
    );
  });
});
