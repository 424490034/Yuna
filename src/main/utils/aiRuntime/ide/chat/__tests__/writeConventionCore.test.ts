/**
 * writeConventionCore 测试 — 覆盖写入时的 CRLF 行尾恢复与 BOM 保留说明。
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  applyWriteConvention,
  buildWriteConventionNote,
  detectWriteConvention,
} from '../writeConventionCore';
import {
  decodeTextBuffer,
  writeTextFileAtomicSync,
} from '../../../core/textEncoding';

describe('detectWriteConvention', () => {
  it('首个换行为 CRLF 时判定 CRLF，并识别 utf8-bom 编码', () => {
    expect(detectWriteConvention('a\r\nb\n', 'utf8')).toEqual({
      crlf: true,
      bom: false,
      encoding: 'utf8',
    });
    expect(detectWriteConvention('a\nb', 'utf8-bom')).toEqual({
      crlf: false,
      bom: true,
      encoding: 'utf8-bom',
    });
  });

  it('无换行或纯 LF 时不判定 CRLF', () => {
    expect(detectWriteConvention('single', 'utf8').crlf).toBe(false);
    expect(detectWriteConvention('a\nb\n', 'utf8').crlf).toBe(false);
  });

  it('utf16 BOM 变体同样视为保留 BOM，并保留实际编码', () => {
    expect(detectWriteConvention('a\nb', 'utf16le-bom')).toEqual({
      crlf: false,
      bom: true,
      encoding: 'utf16le-bom',
    });
  });
});

describe('applyWriteConvention', () => {
  it('纯 LF 内容写回 CRLF 文件时恢复 CRLF', () => {
    expect(applyWriteConvention('a\nb\n', { crlf: true, bom: false, encoding: 'utf8' })).toBe(
      'a\r\nb\r\n',
    );
  });

  it('内容已含 CR 或文件本身是 LF 时原样返回', () => {
    expect(applyWriteConvention('a\r\nb', { crlf: true, bom: false, encoding: 'utf8' })).toBe(
      'a\r\nb',
    );
    expect(applyWriteConvention('a\nb', { crlf: false, bom: true, encoding: 'utf8-bom' })).toBe(
      'a\nb',
    );
  });

  it('空内容原样返回（保留清空文件语义）', () => {
    expect(applyWriteConvention('', { crlf: true, bom: true, encoding: 'utf8-bom' })).toBe('');
  });
});

describe('buildWriteConventionNote', () => {
  it('无保留约定时不产生提示', () => {
    expect(buildWriteConventionNote({ crlf: false, bom: false, encoding: 'utf8' })).toBeUndefined();
  });

  it('同时保留 CRLF 与 UTF-8 BOM 时给出可读说明', () => {
    expect(buildWriteConventionNote({ crlf: true, bom: true, encoding: 'utf8-bom' })).toBe(
      "Note: kept the replaced file's CRLF line endings and UTF-8 BOM.",
    );
  });

  it('BOM 文案按实际编码回执（UTF-16LE / UTF-16BE）', () => {
    expect(buildWriteConventionNote({ crlf: false, bom: true, encoding: 'utf16le-bom' })).toBe(
      "Note: kept the replaced file's UTF-16LE BOM.",
    );
    expect(buildWriteConventionNote({ crlf: false, bom: true, encoding: 'utf16be-bom' })).toBe(
      "Note: kept the replaced file's UTF-16BE BOM.",
    );
  });
});

describe('CRLF + BOM 写回回归（探测/变换/落盘组合）', () => {
  it('替换 CRLF+UTF-8 BOM 文件后行尾与 BOM 均保持', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'yuna-write-convention-'));
    const file = path.join(root, 'demo.ts');
    try {
      writeTextFileAtomicSync(file, 'const a = 1;\r\nconst b = 2;\r\n', 'utf8-bom');
      const previousBuffer = readFileSync(file);
      const decoded = decodeTextBuffer(previousBuffer);
      expect(decoded.encoding).toBe('utf8-bom');

      const convention = detectWriteConvention(decoded.text, decoded.encoding);
      expect(convention).toEqual({ crlf: true, bom: true, encoding: 'utf8-bom' });

      const nextText = applyWriteConvention('const a = 3;\nconst b = 4;\n', convention);
      writeTextFileAtomicSync(file, nextText, decoded.encoding);

      const written = readFileSync(file);
      expect(written[0]).toBe(0xef);
      expect(written[1]).toBe(0xbb);
      expect(written[2]).toBe(0xbf);
      const writtenText = decodeTextBuffer(written).text;
      expect(writtenText).toBe('const a = 3;\r\nconst b = 4;\r\n');
      expect(writtenText.match(/(?<!\r)\n/g)).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
