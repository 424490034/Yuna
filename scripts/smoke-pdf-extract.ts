import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { extractPdfText } from '../src/main/utils/aiRuntime/ide/chat/tools/readMedia/pdfTextService';

/**
 * 生成 PDF 并验证真实 pdfjs 抽取
 */
const main = async (): Promise<void> => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'yuna-pdf-smoke-'));
  const filePath = path.join(directory, 'sample.pdf');
  try {
    const document = await PDFDocument.create();
    const font = await document.embedFont(StandardFonts.Helvetica);
    const page = document.addPage([300, 200]);
    page.drawText('Hello PDF Read', { x: 20, y: 100, size: 20, font });
    await writeFile(filePath, await document.save());
    const result = await extractPdfText({ filePath });
    if (!result.ok) {
      throw new Error(`PDF 抽取失败：${result.errorKind} ${result.message}`);
    }
    if (
      result.value.totalPages !== 1 ||
      !result.value.text.includes('Hello PDF Read')
    ) {
      throw new Error('PDF 抽取结果不符合预期');
    }
    process.stdout.write(
      `PDF smoke ok: ${result.value.totalPages} page, ${result.value.text.length} chars\n`,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
