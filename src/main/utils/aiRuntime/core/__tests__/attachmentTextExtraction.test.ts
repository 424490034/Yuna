/**
 * @jest-environment node
 */
// info attachmentTextExtraction 单元测试
// info 覆盖：扩展名分发、缓存命中/失效、二进制检测、取消信号、不支持格式

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    verbose: jest.fn(),
    silly: jest.fn(),
  },
}));

// info mock fs/promises（避免真实文件 IO）
jest.mock('fs/promises', () => ({
  readFile: jest.fn(),
  stat: jest.fn(),
}));

// info mock FileProcessingService（避免真实 pdfjs-dist 加载）
jest.mock('../../inference/FileProcessingService', () => ({
  fileProcessingService: {
    processPdf: jest.fn(),
    processImage: jest.fn(),
    documentToMarkdown: jest.fn(),
  },
}));

// info mock mammoth 动态导入
jest.mock('mammoth', () => ({
  extractRawText: jest.fn(),
}));

// info mock xlsx 动态导入
jest.mock('xlsx', () => ({
  readFile: jest.fn(),
  utils: {
    sheet_to_csv: jest.fn(),
  },
}));

import { readFile, stat } from 'fs/promises';
import {
  extractAttachmentText,
  noExtractableTextNote,
  clearExtractionCache,
  isExtractableExt,
} from '../attachmentTextExtraction';
import { fileProcessingService } from '../../inference/FileProcessingService';

// info 取被 mock 模块的引用
const mockedReadFile = readFile as jest.MockedFunction<typeof readFile>;
const mockedStat = stat as jest.MockedFunction<typeof stat>;
const mockedProcessPdf = fileProcessingService.processPdf as jest.MockedFunction<
  typeof fileProcessingService.processPdf
>;
const mockedMammoth = jest.requireMock('mammoth') as {
  extractRawText: jest.Mock;
};
const mockedXlsx = jest.requireMock('xlsx') as {
  readFile: jest.Mock;
  utils: { sheet_to_csv: jest.Mock };
};

describe('attachmentTextExtraction - noExtractableTextNote', () => {
  // info 提示文本包含文件名
  it('应在提示中包含文件名', () => {
    const note = noExtractableTextNote('report.pdf');
    expect(note).toContain('report.pdf');
    expect(note).toContain('No extractable text');
  });
});

describe('attachmentTextExtraction - isExtractableExt', () => {
  // info 已知可提取扩展名返回 true
  it('应对支持文档扩展名返回 true', () => {
    expect(isExtractableExt('pdf')).toBe(true);
    expect(isExtractableExt('docx')).toBe(true);
    expect(isExtractableExt('xlsx')).toBe(true);
    expect(isExtractableExt('txt')).toBe(true);
    expect(isExtractableExt('md')).toBe(true);
    expect(isExtractableExt('json')).toBe(true);
    expect(isExtractableExt('html')).toBe(true);
    expect(isExtractableExt('csv')).toBe(true);
    expect(isExtractableExt('ts')).toBe(true);
  });

  // info 不支持的扩展名返回 false
  it('应对不支持的扩展名返回 false', () => {
    expect(isExtractableExt('doc')).toBe(false);
    expect(isExtractableExt('pptx')).toBe(false);
    expect(isExtractableExt('exe')).toBe(false);
    expect(isExtractableExt('zip')).toBe(false);
  });

  // info 带点的扩展名也能识别
  it('应处理带前导点的扩展名', () => {
    expect(isExtractableExt('.pdf')).toBe(true);
    expect(isExtractableExt('.docx')).toBe(true);
  });
});

describe('attachmentTextExtraction - extractAttachmentText', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearExtractionCache();
  });

  // info PDF 走 fileProcessingService.processPdf
  it('应通过 fileProcessingService 提取 PDF 文本', async () => {
    const filePath = '/tmp/test.pdf';
    mockedStat.mockResolvedValue({
      mtimeMs: 1000,
      size: 100,
    } as never);
    mockedProcessPdf.mockResolvedValue({ text: 'PDF 内容' });

    const result = await extractAttachmentText(filePath);

    expect(result).toBe('PDF 内容');
    expect(mockedProcessPdf).toHaveBeenCalledWith(filePath);
  });

  // info DOCX 走 mammoth.extractRawText
  it('应通过 mammoth 提取 DOCX 文本', async () => {
    const filePath = '/tmp/test.docx';
    mockedStat.mockResolvedValue({
      mtimeMs: 1000,
      size: 100,
    } as never);
    mockedMammoth.extractRawText.mockResolvedValue({ value: 'DOCX 内容' });

    const result = await extractAttachmentText(filePath);

    expect(result).toBe('DOCX 内容');
    expect(mockedMammoth.extractRawText).toHaveBeenCalledWith({ path: filePath });
  });

  // info XLSX 走 xlsx 库按工作表拼接
  it('应通过 xlsx 库提取 XLSX 文本', async () => {
    const filePath = '/tmp/test.xlsx';
    mockedStat.mockResolvedValue({
      mtimeMs: 1000,
      size: 100,
    } as never);
    mockedXlsx.readFile.mockReturnValue({
      SheetNames: ['Sheet1', 'Sheet2'],
      Sheets: {
        Sheet1: {},
        Sheet2: {},
      },
    });
    mockedXlsx.utils.sheet_to_csv
      .mockReturnValueOnce('A,B,C\n1,2,3')
      .mockReturnValueOnce('X,Y\n4,5');

    const result = await extractAttachmentText(filePath);

    expect(result).toContain('【工作表: Sheet1】');
    expect(result).toContain('A,B,C');
    expect(result).toContain('【工作表: Sheet2】');
    expect(result).toContain('X,Y');
  });

  // info 纯文本直接读取
  it('应直接读取纯文本文件', async () => {
    const filePath = '/tmp/test.txt';
    mockedStat.mockResolvedValue({
      mtimeMs: 1000,
      size: 100,
    } as never);
    mockedReadFile.mockResolvedValue('纯文本内容' as never);

    const result = await extractAttachmentText(filePath);

    expect(result).toBe('纯文本内容');
    expect(mockedReadFile).toHaveBeenCalledWith(filePath, 'utf-8');
  });

  // info HTML 剥离标签
  it('应剥离 HTML 标签保留文本', async () => {
    const filePath = '/tmp/test.html';
    mockedStat.mockResolvedValue({
      mtimeMs: 1000,
      size: 100,
    } as never);
    mockedReadFile.mockResolvedValue(
      '<html><body><h1>标题</h1><p>段落</p></body></html>' as never,
    );

    const result = await extractAttachmentText(filePath);

    expect(result).not.toContain('<');
    expect(result).toContain('标题');
    expect(result).toContain('段落');
  });

  // info JSON pretty-print
  it('应将 JSON 解析后 pretty-print', async () => {
    const filePath = '/tmp/test.json';
    mockedStat.mockResolvedValue({
      mtimeMs: 1000,
      size: 100,
    } as never);
    mockedReadFile.mockResolvedValue('{"a":1,"b":2}' as never);

    const result = await extractAttachmentText(filePath);

    expect(result).toContain('"a": 1');
    expect(result).toContain('"b": 2');
  });

  // info JSON 解析失败回退原文
  it('应在 JSON 解析失败时回退到原文', async () => {
    const filePath = '/tmp/bad.json';
    mockedStat.mockResolvedValue({
      mtimeMs: 1000,
      size: 100,
    } as never);
    mockedReadFile.mockResolvedValue('不是合法 JSON' as never);

    const result = await extractAttachmentText(filePath);

    expect(result).toBe('不是合法 JSON');
  });

  // info 不支持的二进制格式返回 null
  it('应对不支持的二进制格式返回 null', async () => {
    const filePath = '/tmp/test.doc';
    mockedStat.mockResolvedValue({
      mtimeMs: 1000,
      size: 100,
    } as never);

    const result = await extractAttachmentText(filePath);

    expect(result).toBeNull();
  });

  // info 无扩展名文件含 NULL 字节视为二进制
  it('应对无扩展名二进制文件返回 null', async () => {
    const filePath = '/tmp/noext';
    mockedStat.mockResolvedValue({
      mtimeMs: 1000,
      size: 100,
    } as never);
    // info 包含 NULL 字节的 Buffer
    const binaryBuffer = Buffer.from([0x41, 0x00, 0x42, 0x00]);
    mockedReadFile.mockResolvedValue(binaryBuffer as never);

    const result = await extractAttachmentText(filePath);

    expect(result).toBeNull();
  });

  // info 无扩展名的纯文本文件可读取
  it('应读取无扩展名的纯文本文件', async () => {
    const filePath = '/tmp/noext-text';
    mockedStat.mockResolvedValue({
      mtimeMs: 1000,
      size: 100,
    } as never);
    const textBuffer = Buffer.from('纯文本内容', 'utf-8');
    mockedReadFile.mockResolvedValue(textBuffer as never);

    const result = await extractAttachmentText(filePath);

    expect(result).toBe('纯文本内容');
  });

  // info 代码文件按文本读取
  it('应将代码文件作为文本读取', async () => {
    const filePath = '/tmp/test.ts';
    mockedStat.mockResolvedValue({
      mtimeMs: 1000,
      size: 100,
    } as never);
    mockedReadFile.mockResolvedValue('const x = 1;' as never);

    const result = await extractAttachmentText(filePath);

    expect(result).toBe('const x = 1;');
  });
});

describe('attachmentTextExtraction - 缓存', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearExtractionCache();
  });

  // info 相同 mtime+size 第二次走缓存
  it('相同文件元信息应命中缓存', async () => {
    const filePath = '/tmp/cached.txt';
    mockedStat.mockResolvedValue({
      mtimeMs: 2000,
      size: 200,
    } as never);
    mockedReadFile.mockResolvedValue('缓存测试' as never);

    // info 第一次调用：走真实提取
    const result1 = await extractAttachmentText(filePath);
    expect(result1).toBe('缓存测试');
    expect(mockedReadFile).toHaveBeenCalledTimes(1);

    // info 第二次调用：应命中缓存，不再读文件
    const result2 = await extractAttachmentText(filePath);
    expect(result2).toBe('缓存测试');
    expect(mockedReadFile).toHaveBeenCalledTimes(1);
  });

  // info mtime 变化导致缓存失效
  it('文件 mtime 变化应使缓存失效', async () => {
    const filePath = '/tmp/changed.txt';
    mockedStat
      .mockResolvedValueOnce({
        mtimeMs: 1000,
        size: 200,
      } as never)
      .mockResolvedValueOnce({
        mtimeMs: 2000,
        size: 200,
      } as never);
    mockedReadFile.mockResolvedValue('更新后内容' as never);

    // info 第一次调用
    const result1 = await extractAttachmentText(filePath);
    expect(result1).toBe('更新后内容');
    expect(mockedReadFile).toHaveBeenCalledTimes(1);

    // info 第二次调用：mtime 变化，应重新提取
    const result2 = await extractAttachmentText(filePath);
    expect(result2).toBe('更新后内容');
    expect(mockedReadFile).toHaveBeenCalledTimes(2);
  });

  // info 显式传入 mtime+size 时不再 stat
  it('显式传入 mtime 和 size 时不应调用 stat', async () => {
    const filePath = '/tmp/explicit.txt';
    mockedReadFile.mockResolvedValue('显式元信息' as never);

    const result = await extractAttachmentText(filePath, undefined, {
      mtime: 5000,
      size: 300,
    });

    expect(result).toBe('显式元信息');
    expect(mockedStat).not.toHaveBeenCalled();
  });

  // info 缓存 null 结果（二进制文件）
  it('应缓存 null 结果避免重复提取二进制文件', async () => {
    const filePath = '/tmp/binary.doc';
    mockedStat.mockResolvedValue({
      mtimeMs: 1000,
      size: 100,
    } as never);

    // info 第一次：返回 null
    const result1 = await extractAttachmentText(filePath);
    expect(result1).toBeNull();

    // info 第二次：应命中缓存（不会调用任何提取器）
    const result2 = await extractAttachmentText(filePath);
    expect(result2).toBeNull();
  });

  // info clearExtractionCache 清空缓存
  it('clearExtractionCache 应清空缓存使下次重新提取', async () => {
    const filePath = '/tmp/clear.txt';
    mockedStat.mockResolvedValue({
      mtimeMs: 1000,
      size: 100,
    } as never);
    mockedReadFile.mockResolvedValue('内容' as never);

    await extractAttachmentText(filePath);
    expect(mockedReadFile).toHaveBeenCalledTimes(1);

    clearExtractionCache();

    await extractAttachmentText(filePath);
    expect(mockedReadFile).toHaveBeenCalledTimes(2);
  });
});

describe('attachmentTextExtraction - 取消信号', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearExtractionCache();
  });

  // info 已取消的信号直接抛出
  it('已取消的 AbortSignal 应抛出 AbortError', async () => {
    const filePath = '/tmp/aborted.txt';
    const controller = new AbortController();
    controller.abort();

    await expect(
      extractAttachmentText(filePath, undefined, { signal: controller.signal }),
    ).rejects.toThrow();
  });

  // info PDF 提取前取消
  it('PDF 提取前取消应抛出', async () => {
    const filePath = '/tmp/aborted.pdf';
    mockedStat.mockResolvedValue({
      mtimeMs: 1000,
      size: 100,
    } as never);

    const controller = new AbortController();
    controller.abort();

    await expect(
      extractAttachmentText(filePath, undefined, { signal: controller.signal }),
    ).rejects.toThrow();
    expect(mockedProcessPdf).not.toHaveBeenCalled();
  });
});

describe('attachmentTextExtraction - 错误处理', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearExtractionCache();
  });

  // info 文件不存在时 stat 抛出
  it('文件不可访问时应抛出原始异常', async () => {
    const filePath = '/tmp/missing.txt';
    mockedStat.mockRejectedValue(new Error('ENOENT') as never);

    await expect(extractAttachmentText(filePath)).rejects.toThrow('ENOENT');
  });

  // info PDF 解析失败应抛出
  it('PDF 解析失败应抛出异常', async () => {
    const filePath = '/tmp/bad.pdf';
    mockedStat.mockResolvedValue({
      mtimeMs: 1000,
      size: 100,
    } as never);
    mockedProcessPdf.mockRejectedValue(new Error('PDF parse failed') as never);

    await expect(extractAttachmentText(filePath)).rejects.toThrow('PDF parse failed');
  });
});
