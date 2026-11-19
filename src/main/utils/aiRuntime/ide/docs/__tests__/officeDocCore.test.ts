/**
 * officeDocCore 测试 — Office 格式识别、DOCX 表格与 PPTX 文本抽取。
 */
import { describe, expect, it } from '@jest/globals';

import {
  detectOfficeFormat,
  normalizeDocxTablesHtml,
  parsePptxPresentation,
  parsePptxSlide,
} from '../officeDocCore';

describe('detectOfficeFormat', () => {
  it('按扩展名识别三种 Office 格式', () => {
    expect(detectOfficeFormat('a.DOCX')).toBe('docx');
    expect(detectOfficeFormat('a.xlsx')).toBe('xlsx');
    expect(detectOfficeFormat('a.pptx')).toBe('pptx');
    expect(detectOfficeFormat('a.pdf')).toBeNull();
  });
});

describe('normalizeDocxTablesHtml', () => {
  it('把 HTML 表格转为 Markdown 表格', () => {
    const html =
      '<h1>标题</h1><p>正文</p>' +
      '<table><tr><td>名称</td><td>数量</td></tr><tr><td>A|B</td><td>2</td></tr></table>';
    const result = normalizeDocxTablesHtml(html);
    expect(result).toContain('<h1>标题</h1>');
    expect(result).toContain('| 名称 | 数量 |');
    expect(result).toContain('| A\\|B | 2 |');
    expect(result).not.toContain('<table>');
  });
});

describe('parsePptxSlide', () => {
  it('按顺序抽取形状文本、表格与备注', () => {
    const slideXml =
      '<p:sld><p:cSld><p:spTree>' +
      '<p:sp><p:txBody><a:p><a:r><a:t>标题</a:t></a:r></a:p>' +
      '<a:p><a:r><a:t>正文</a:t></a:r></a:p></p:txBody></p:sp>' +
      '<p:graphicFrame><a:graphic><a:graphicData><a:tbl>' +
      '<a:tr><a:tc><a:txBody><a:p><a:r><a:t>列1</a:t></a:r></a:p></a:txBody></a:tc>' +
      '<a:tc><a:txBody><a:p><a:r><a:t>列2</a:t></a:r></a:p></a:txBody></a:tc></a:tr>' +
      '<a:tr><a:tc><a:txBody><a:p><a:r><a:t>值1</a:t></a:r></a:p></a:txBody></a:tc>' +
      '<a:tc><a:txBody><a:p><a:r><a:t>值2</a:t></a:r></a:p></a:txBody></a:tc></a:tr>' +
      '</a:tbl></a:graphicData></a:graphic></p:graphicFrame>' +
      '</p:spTree></p:cSld></p:sld>';
    const notesXml =
      '<p:notes><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>备注内容</a:t></a:r></a:p>' +
      '</p:txBody></p:sp></p:spTree></p:cSld></p:notes>';
    const result = parsePptxSlide(slideXml, notesXml);
    expect(result.texts).toEqual(['标题', '正文']);
    expect(result.tables).toEqual([['| 列1 | 列2 |', '| --- | --- |', '| 值1 | 值2 |'].join('\n')]);
    expect(result.notes).toEqual(['备注内容']);
  });
});

describe('parsePptxPresentation', () => {
  it('按 presentation 关系顺序返回幻灯片路径', () => {
    const presentationXml =
      '<p:presentation><p:sldIdLst><p:sldId r:id="rId2"/><p:sldId r:id="rId1"/></p:sldIdLst></p:presentation>';
    const relsXml =
      '<Relationships>' +
      '<Relationship Id="rId1" Target="slides/slide1.xml"/>' +
      '<Relationship Id="rId2" Target="slides/slide2.xml"/>' +
      '</Relationships>';
    expect(parsePptxPresentation(presentationXml, relsXml)).toEqual([
      'ppt/slides/slide2.xml',
      'ppt/slides/slide1.xml',
    ]);
  });

  it('关系缺失时按幻灯片编号排序', () => {
    const presentationXml = '<p:presentation><p:sldIdLst></p:sldIdLst></p:presentation>';
    const members = ['ppt/slides/slide2.xml', 'ppt/slides/slide10.xml', 'ppt/slides/slide1.xml'];
    expect(parsePptxPresentation(presentationXml, '', members)).toEqual([
      'ppt/slides/slide1.xml',
      'ppt/slides/slide2.xml',
      'ppt/slides/slide10.xml',
    ]);
  });
});
