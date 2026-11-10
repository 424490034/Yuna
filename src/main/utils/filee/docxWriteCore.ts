/**
 * docxWriteCore — 文档块生成 docx 的 IO 适配层。
 *
 * 只负责把结构化块映射为 docx 元素并打包；不解析 Markdown、不改写文本。
 * docx 依赖按需动态加载，避免未启用格式清洗时增加启动开销。
 */

import type { DocBlock } from './docxMarkdownCore';

/** 文档块序列生成 docx Buffer（动态加载 docx） */
export async function buildDocxBuffer(blocks: ReadonlyArray<DocBlock>): Promise<Buffer> {
  const { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } =
    await import('docx');
  const headingLevels = [
    HeadingLevel.HEADING_1,
    HeadingLevel.HEADING_2,
    HeadingLevel.HEADING_3,
    HeadingLevel.HEADING_4,
    HeadingLevel.HEADING_5,
    HeadingLevel.HEADING_6,
  ];

  /** 单块转 docx 元素 */
  const blockToDocx = (block: DocBlock): InstanceType<typeof Paragraph> | InstanceType<typeof Table> => {
    if (block.kind === 'heading') {
      return new Paragraph({
        text: block.text,
        heading: headingLevels[block.level - 1],
      });
    }
    if (block.kind === 'bullet') {
      return new Paragraph({ text: block.text, bullet: { level: 0 } });
    }
    if (block.kind === 'numbered') {
      return new Paragraph({ text: block.text });
    }
    if (block.kind === 'code') {
      return new Paragraph({
        children: [new TextRun({ text: block.text, font: 'Consolas' })],
      });
    }
    if (block.kind === 'table') {
      return new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: block.rows.map(
          (row) =>
            new TableRow({
              children: row.map((cell) => new TableCell({ children: [new Paragraph({ text: cell })] })),
            }),
        ),
      });
    }
    return new Paragraph({ text: block.text });
  };

  const document = new Document({
    sections: [
      {
        properties: {},
        children: blocks.map(blockToDocx),
      },
    ],
  });
  return Packer.toBuffer(document);
}
