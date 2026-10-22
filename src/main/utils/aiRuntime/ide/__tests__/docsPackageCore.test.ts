/**
 * 文档打包单测：ZIP、DOCX、XLSX、PPTX
 *
 * 说明：设置环境变量 YUAN_DOCS_ARTIFACT_DIR 时会把样例落盘，供外部工具复核。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildStoredZip, crc32 } from '../docs/zipStoreCore';
import { buildDocx } from '../docs/docxBuildCore';
import { buildXlsx, columnLetter } from '../docs/xlsxBuildCore';
import { buildPptx } from '../docs/pptxBuildCore';

/** 读取 store 方式 ZIP 的条目 */
function readZip(buffer: Buffer): Map<string, Buffer> {
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('缺少目录尾');
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  const entries = new Map<string, Buffer>();
  for (let index = 0; index < count; index += 1) {
    expect(buffer.readUInt32LE(offset)).toBe(0x02014b50);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const size = buffer.readUInt32LE(localOffset + 18);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const data = buffer.subarray(dataStart, dataStart + size);
    expect(buffer.readUInt32LE(localOffset + 14)).toBe(crc32(data));
    entries.set(name, data);
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** 文本条目 */
function textOf(entries: Map<string, Buffer>, path: string): string {
  const data = entries.get(path);
  if (!data) throw new Error(`缺少条目 ${path}`);
  return data.toString('utf8');
}

describe('ZIP 打包', () => {
  it('条目可往返且校验值正确', () => {
    const zip = buildStoredZip([
      { path: 'a.txt', content: 'hello' },
      { path: 'dir/b.xml', content: '<x/>' },
    ]);
    const entries = readZip(zip);
    expect(entries.size).toBe(2);
    expect(textOf(entries, 'a.txt')).toBe('hello');
    expect(textOf(entries, 'dir/b.xml')).toBe('<x/>');
  });

  it('同输入产出字节一致', () => {
    const first = buildStoredZip([{ path: 'a.txt', content: 'same' }]);
    const second = buildStoredZip([{ path: 'a.txt', content: 'same' }]);
    expect(first.equals(second)).toBe(true);
  });

  it('重复路径与越界路径被拒绝', () => {
    expect(() =>
      buildStoredZip([
        { path: 'a.txt', content: '1' },
        { path: 'a.txt', content: '2' },
      ]),
    ).toThrow('重复');
    expect(() => buildStoredZip([{ path: '../evil.txt', content: 'x' }])).toThrow('非法');
  });

  it('CRC32 标准向量', () => {
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926);
  });
});

describe('DOCX 生成', () => {
  /** 样例块 */
  const blocks = [
    { type: 'heading' as const, level: 1 as const, text: '项目周报' },
    { type: 'paragraph' as const, text: '本周完成 <核心> 与 & 收尾' },
    { type: 'bullet' as const, items: ['第一项', '第二项'] },
    { type: 'numbered' as const, items: ['步骤一'] },
    { type: 'code' as const, text: 'const a = 1;\nconsole.log(a);' },
    {
      type: 'table' as const,
      rows: [
        ['模块', '状态'],
        ['运行时', '完成'],
      ],
      header: true,
    },
  ];

  it('包结构与关键部件齐全', () => {
    const entries = readZip(buildDocx(blocks, { title: '周报' }));
    expect([...entries.keys()]).toEqual(
      expect.arrayContaining([
        '[Content_Types].xml',
        '_rels/.rels',
        'word/document.xml',
        'word/styles.xml',
        'word/numbering.xml',
        'docProps/core.xml',
      ]),
    );
  });

  it('标题、列表、表格与转义正确', () => {
    const xml = textOf(readZip(buildDocx(blocks)), 'word/document.xml');
    expect(xml).toContain('<w:pStyle w:val="Heading1"/>');
    expect(xml).toContain('<w:numId w:val="1"/>');
    expect(xml).toContain('<w:numId w:val="2"/>');
    expect(xml).toContain('<w:tbl>');
    expect(xml).toContain('&lt;核心&gt; 与 &amp; 收尾');
    expect(xml).toContain('<w:br/>');
  });

  it('属性标题写入且转义', () => {
    const core = textOf(readZip(buildDocx([], { title: 'A&B' })), 'docProps/core.xml');
    expect(core).toContain('<dc:title>A&amp;B</dc:title>');
  });

  it('可落盘供外部复核', () => {
    const dir = process.env.YUAN_DOCS_ARTIFACT_DIR;
    if (!dir) return;
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'sample.docx'), buildDocx(blocks, { title: '周报' }));
  });
});

describe('XLSX 生成', () => {
  it('列号换算', () => {
    expect(columnLetter(0)).toBe('A');
    expect(columnLetter(25)).toBe('Z');
    expect(columnLetter(26)).toBe('AA');
    expect(columnLetter(701)).toBe('ZZ');
  });

  it('表名清洗与去重', () => {
    const entries = readZip(
      buildXlsx([
        { name: 'a/b:c', rows: [['x']] },
        { name: 'a b c', rows: [['y']] },
      ]),
    );
    const workbook = textOf(entries, 'xl/workbook.xml');
    expect(workbook).toContain('name="a b c"');
    expect(workbook).toContain('name="a b c (2)"');
  });

  it('字符串内联、数字与布尔按类型写入', () => {
    const xml = textOf(
      readZip(
        buildXlsx([
          {
            name: '数据',
            header: true,
            rows: [
              ['名称', '数量', '启用'],
              ['甲<乙>', 12, true],
              [null, 0, false],
            ],
          },
        ]),
      ),
      'xl/worksheets/sheet1.xml',
    );
    expect(xml).toContain('t="inlineStr" s="1"');
    expect(xml).toContain('甲&lt;乙&gt;');
    expect(xml).toContain('<v>12</v>');
    expect(xml).toContain('t="b"');
    expect(xml).toContain('state="frozen"');
  });

  it('空表仍有合法维度', () => {
    const xml = textOf(
      readZip(buildXlsx([{ name: '空', rows: [] }])),
      'xl/worksheets/sheet1.xml',
    );
    expect(xml).toContain('<dimension ref="A1:A1"/>');
  });

  it('可落盘供外部复核', () => {
    const dir = process.env.YUAN_DOCS_ARTIFACT_DIR;
    if (!dir) return;
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'sample.xlsx'),
      buildXlsx([
        {
          name: '汇总',
          header: true,
          columnWidths: [20, 12],
          rows: [
            ['模块', '用例数'],
            ['运行时', 50],
            ['生态', 31],
          ],
        },
      ]),
    );
  });
});

describe('PPTX 生成', () => {
  const slides = [
    { title: '一期总结', bullets: ['暂停门', '计量层 <done>'] },
    { title: '二期进度', bullets: [] },
  ];

  it('页数与关系编号正确', () => {
    const entries = readZip(buildPptx(slides));
    expect(entries.has('ppt/slides/slide1.xml')).toBe(true);
    expect(entries.has('ppt/slides/slide2.xml')).toBe(true);
    expect(entries.has('ppt/slides/_rels/slide2.xml.rels')).toBe(true);
    const presentation = textOf(entries, 'ppt/presentation.xml');
    expect(presentation).toContain('r:id="rId2"');
    expect(presentation).toContain('r:id="rId3"');
  });

  it('母版、版式与主题齐全', () => {
    const entries = readZip(buildPptx(slides));
    expect(entries.has('ppt/slideMasters/slideMaster1.xml')).toBe(true);
    expect(entries.has('ppt/slideLayouts/slideLayout1.xml')).toBe(true);
    expect(entries.has('ppt/theme/theme1.xml')).toBe(true);
  });

  it('文本转义且空要点保留空段落', () => {
    const entries = readZip(buildPptx(slides));
    expect(textOf(entries, 'ppt/slides/slide1.xml')).toContain('计量层 &lt;done&gt;');
    expect(textOf(entries, 'ppt/slides/slide2.xml')).toContain('<a:endParaRPr');
  });

  it('空页列表被拒绝', () => {
    expect(() => buildPptx([])).toThrow('至少需要一页');
  });

  it('可落盘供外部复核', () => {
    const dir = process.env.YUAN_DOCS_ARTIFACT_DIR;
    if (!dir) return;
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'sample.pptx'), buildPptx(slides, { title: '总结' }));
  });
});
