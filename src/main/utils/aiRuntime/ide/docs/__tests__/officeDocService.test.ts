/**
 * officeDocService 测试 — 真实 DOCX/XLSX/PPTX 临时样本抽取与边界。
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
} from 'docx';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';

import { extractOfficeDocument } from '../officeDocService';

jest.setTimeout(30_000);

/** 临时工作区 */
let workDir = '';

beforeEach(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'yuna-office-'));
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

/** 生成带标题、正文与表格的 DOCX */
async function createDocx(): Promise<string> {
  const document = new Document({
    sections: [
      {
        children: [
          new Paragraph({ text: '季度报告', heading: HeadingLevel.HEADING_1 }),
          new Paragraph({ children: [new TextRun('营业收入持续增长')] }),
          new Table({
            rows: [
              new TableRow({
                children: [
                  new TableCell({ children: [new Paragraph('项目')] }),
                  new TableCell({ children: [new Paragraph('金额')] }),
                ],
              }),
              new TableRow({
                children: [
                  new TableCell({ children: [new Paragraph('收入')] }),
                  new TableCell({ children: [new Paragraph('128')] }),
                ],
              }),
            ],
          }),
        ],
      },
    ],
  });
  const filePath = join(workDir, 'report.docx');
  await writeFile(filePath, await Packer.toBuffer(document));
  return filePath;
}

/** 生成两个工作表的 XLSX */
async function createXlsx(): Promise<string> {
  const workbook = XLSX.utils.book_new();
  const first = XLSX.utils.aoa_to_sheet([
    ['城市', '销量'],
    ['北京', 12],
    ['上海', 8],
  ]);
  const second = XLSX.utils.aoa_to_sheet([
    ['指标', '数值'],
    ['转化率', '3.5%'],
  ]);
  XLSX.utils.book_append_sheet(workbook, first, '销售');
  XLSX.utils.book_append_sheet(workbook, second, '指标');
  const filePath = join(workDir, 'data.xlsx');
  XLSX.writeFile(workbook, filePath);
  return filePath;
}

/** 生成含表格、备注与两页幻灯片的 PPTX */
async function createPptx(): Promise<string> {
  const zip = new JSZip();
  zip.file(
    'ppt/presentation.xml',
    '<p:presentation><p:sldIdLst><p:sldId r:id="rId1"/><p:sldId r:id="rId2"/></p:sldIdLst></p:presentation>',
  );
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    '<Relationships>' +
      '<Relationship Id="rId1" Target="slides/slide1.xml"/>' +
      '<Relationship Id="rId2" Target="slides/slide2.xml"/>' +
      '</Relationships>',
  );
  zip.file(
    'ppt/slides/slide1.xml',
    '<p:sld><p:cSld><p:spTree>' +
      '<p:sp><p:txBody><a:p><a:r><a:t>年度总结</a:t></a:r></a:p></p:txBody></p:sp>' +
      '<p:graphicFrame><a:graphic><a:graphicData><a:tbl>' +
      '<a:tr><a:tc><a:txBody><a:p><a:r><a:t>指标</a:t></a:r></a:p></a:txBody></a:tc>' +
      '<a:tc><a:txBody><a:p><a:r><a:t>数值</a:t></a:r></a:p></a:txBody></a:tc></a:tr>' +
      '<a:tr><a:tc><a:txBody><a:p><a:r><a:t>增长</a:t></a:r></a:p></a:txBody></a:tc>' +
      '<a:tc><a:txBody><a:p><a:r><a:t>20%</a:t></a:r></a:p></a:txBody></a:tc></a:tr>' +
      '</a:tbl></a:graphicData></a:graphic></p:graphicFrame>' +
      '</p:spTree></p:cSld></p:sld>',
  );
  zip.file(
    'ppt/slides/slide2.xml',
    '<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>下一步计划</a:t></a:r></a:p>' +
      '</p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
  );
  zip.file(
    'ppt/notesSlides/notesSlide1.xml',
    '<p:notes><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>讲解备注</a:t></a:r></a:p>' +
      '</p:txBody></p:sp></p:spTree></p:cSld></p:notes>',
  );
  const filePath = join(workDir, 'deck.pptx');
  await writeFile(filePath, await zip.generateAsync({ type: 'nodebuffer' }));
  return filePath;
}

describe('extractOfficeDocument', () => {
  it('抽取 DOCX 标题、正文与表格', async () => {
    const filePath = await createDocx();
    const result = await extractOfficeDocument({ filePath, format: 'docx' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.format).toBe('docx');
    expect(result.value.markdown).toContain('季度报告');
    expect(result.value.markdown).toContain('营业收入持续增长');
    expect(result.value.markdown).toContain('| 项目 | 金额 |');
    expect(result.value.markdown).toContain('| 收入 | 128 |');
  });

  it('抽取 XLSX 每个工作表的表格', async () => {
    const filePath = await createXlsx();
    const result = await extractOfficeDocument({ filePath, format: 'xlsx' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.markdown).toContain('## 销售');
    expect(result.value.markdown).toContain('| 城市 | 销量 |');
    expect(result.value.markdown).toContain('| 北京 | 12 |');
    expect(result.value.markdown).toContain('## 指标');
    expect(result.value.markdown).toContain('| 转化率 | 3.5% |');
  });

  it('抽取 PPTX 幻灯片文本、表格与备注', async () => {
    const filePath = await createPptx();
    const result = await extractOfficeDocument({ filePath, format: 'pptx' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.markdown).toContain('## 幻灯片 1');
    expect(result.value.markdown).toContain('年度总结');
    expect(result.value.markdown).toContain('| 指标 | 数值 |');
    expect(result.value.markdown).toContain('| 增长 | 20% |');
    expect(result.value.markdown).toContain('### 备注');
    expect(result.value.markdown).toContain('讲解备注');
    expect(result.value.markdown).toContain('## 幻灯片 2');
    expect(result.value.markdown).toContain('下一步计划');
  });

  it('损坏 Office 文件返回解析错误', async () => {
    const filePath = join(workDir, 'broken.docx');
    await writeFile(filePath, Buffer.from('not a zip container'));
    const result = await extractOfficeDocument({ filePath, format: 'docx' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorKind).toBe('office_parse_failed');
    }
  });

  it('超过源文件上限时返回明确错误', async () => {
    const filePath = await createXlsx();
    const result = await extractOfficeDocument({ filePath, format: 'xlsx', maxBytes: 10 });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorKind).toBe('office_file_too_large');
    }
  });
});
