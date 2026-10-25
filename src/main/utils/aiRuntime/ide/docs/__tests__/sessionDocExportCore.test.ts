/**
 * 会话文稿导出单测（DOCX / XLSX / PPTX 字节装配）
 *
 * @jest-environment node
 */

import {
  buildSessionDocx,
  buildSessionPptx,
  buildSessionXlsx,
} from '../sessionDocExportCore';
import { buildSessionHtml } from '../htmlBuildCore';
import { buildSessionEpub } from '../epubBuildCore';

/** 样例会话 */
const messages = [
  { role: 'user', content: '你好\n请总结', at: 1_700_000_000_000 },
  { role: 'assistant', content: '第一点\n第二点\n第三点' },
];

/** ZIP 魔数（Office 文档均为 ZIP 容器） */
function expectZip(buffer: Buffer): void {
  expect(buffer.length).toBeGreaterThan(100);
  expect(buffer.subarray(0, 2).toString('latin1')).toBe('PK');
}

describe('sessionDocExportCore', () => {
  it('DOCX 生成 ZIP 容器', () => {
    expectZip(buildSessionDocx(messages, '会话导出'));
  });

  it('XLSX 生成 ZIP 容器', () => {
    expectZip(buildSessionXlsx(messages, '会话导出'));
  });

  it('PPTX 生成 ZIP 容器', () => {
    expectZip(buildSessionPptx(messages, '会话导出'));
  });

  it('HTML 输出带标题与消息分段', () => {
    const html = buildSessionHtml(messages, '会话导出');
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('会话导出');
    expect(html).toContain('助手');
    expect(html).toContain('第二点');
  });

  it('EPUB 产出 ZIP 包且 mimetype 首条', () => {
    const epub = buildSessionEpub(messages, '会话导出');
    expectZip(epub);
    // info store 模式首条文件名紧跟 30 字节本地头
    expect(epub.subarray(30, 30 + 8).toString('utf8')).toBe('mimetype');
  });

  it('空会话仍可生成三类文档', () => {
    expectZip(buildSessionDocx([], '空会话'));
    expectZip(buildSessionXlsx([], '空会话'));
    expectZip(buildSessionPptx([], '空会话'));
  });
});
