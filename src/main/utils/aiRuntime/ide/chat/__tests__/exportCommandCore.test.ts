/**
 * 导出命令单测（解析、扩展名、文件名、消息装配）
 */

import {
  buildExportFileName,
  exportFileExtension,
  isExportCommandText,
  parseExportCommand,
  toExportMessages,
} from '../exportCommandCore';

describe('parseExportCommand', () => {
  it('缺省导出 markdown', () => {
    expect(parseExportCommand('/export')).toEqual({ format: 'markdown' });
    expect(parseExportCommand('/导出')).toEqual({ format: 'markdown' });
  });

  it('识别 md / markdown / json', () => {
    expect(parseExportCommand('/export md')?.format).toBe('markdown');
    expect(parseExportCommand('/export markdown')?.format).toBe('markdown');
    expect(parseExportCommand('/导出 json')?.format).toBe('json');
  });

  it('识别 office 格式与别名', () => {
    expect(parseExportCommand('/export docx')?.format).toBe('docx');
    expect(parseExportCommand('/export word')?.format).toBe('docx');
    expect(parseExportCommand('/export xlsx')?.format).toBe('xlsx');
    expect(parseExportCommand('/export excel')?.format).toBe('xlsx');
    expect(parseExportCommand('/export pptx')?.format).toBe('pptx');
    expect(parseExportCommand('/export ppt')?.format).toBe('pptx');
  });

  it('识别 html / epub 与别名', () => {
    expect(parseExportCommand('/export html')?.format).toBe('html');
    expect(parseExportCommand('/export htm')?.format).toBe('html');
    expect(parseExportCommand('/export epub')?.format).toBe('epub');
  });

  it('未知格式只回显用法', () => {
    const parsed = parseExportCommand('/export pdf');
    expect(parsed?.format).toBe('markdown');
    expect(parsed?.error).toContain('未知导出格式');
  });

  it('非导出命令返回 null', () => {
    expect(parseExportCommand('/context')).toBeNull();
    expect(parseExportCommand('export')).toBeNull();
    expect(parseExportCommand('/exporter')).toBeNull();
  });

  it('命令判定与解析一致', () => {
    expect(isExportCommandText('/export json')).toBe(true);
    expect(isExportCommandText('/compact')).toBe(false);
  });
});

describe('文件命名', () => {
  it('扩展名随格式变化', () => {
    expect(exportFileExtension('markdown')).toBe('md');
    expect(exportFileExtension('json')).toBe('json');
    expect(exportFileExtension('docx')).toBe('docx');
    expect(exportFileExtension('xlsx')).toBe('xlsx');
    expect(exportFileExtension('pptx')).toBe('pptx');
    expect(exportFileExtension('html')).toBe('html');
    expect(exportFileExtension('epub')).toBe('epub');
  });

  it('文件名含线程 id 与可读时间戳，且过滤非法字符', () => {
    const name = buildExportFileName('thread/a b', 'json', Date.UTC(2026, 0, 2, 3, 4, 5));
    expect(name).toContain('thread_a_b');
    expect(name.endsWith('.json')).toBe(true);
    expect(name).toContain('2026-01-02');
    expect(/[\\/:*?"<>|]/.test(name)).toBe(false);
  });
});

describe('toExportMessages', () => {
  it('仅保留用户与助手消息', () => {
    const messages = toExportMessages([
      { role: 'user', content: '问' },
      { role: 'assistant', content: '答', at: 1000 },
      { role: 'tool', content: '工具输出' },
      { role: 'system', content: '系统' },
    ]);
    expect(messages).toEqual([
      { role: 'user', content: '问' },
      { role: 'assistant', content: '答', at: 1000 },
    ]);
  });
});
