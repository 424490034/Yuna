/**
 * @jest-environment node
 */
// info fileLookup 单元测试
// info 覆盖：附件查找、分页（含 UTF-16 代理对）、图片 OCR、音视频/二进制提示、错误处理、取消信号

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

// info mock FileProcessingService（避免真实 OCR 加载）
jest.mock('../../inference/FileProcessingService', () => ({
  fileProcessingService: {
    processImage: jest.fn(),
    processPdf: jest.fn(),
    documentToMarkdown: jest.fn(),
  },
}));

// info mock extractAttachmentText（隔离 fileLookup 与提取实现）
jest.mock('../attachmentTextExtraction', () => ({
  extractAttachmentText: jest.fn(),
  noExtractableTextNote: jest.fn(
    (filename: string) =>
      `No extractable text found in "${filename}" - it may be a scanned or image-only document.`,
  ),
}));

import {
  lookupFile,
  isReadFileError,
  readFileModelOutput,
  READ_FILE_PAGE_SIZE,
  READ_FILE_DESCRIPTION,
} from '../fileLookup';
import type { ReadFileInput, ReadFileResult, ReadFileContext } from '../fileLookup';
import type { FileAttachmentRef } from '../attachmentRouter';
import { fileProcessingService } from '../../inference/FileProcessingService';
import { extractAttachmentText } from '../attachmentTextExtraction';

// info 取被 mock 模块的引用
const mockedProcessImage = fileProcessingService.processImage as jest.MockedFunction<
  typeof fileProcessingService.processImage
>;
const mockedExtractAttachmentText = extractAttachmentText as jest.MockedFunction<
  typeof extractAttachmentText
>;

// info 构造附件引用
function makeAttachment(
  handle: string,
  filePath: string,
): FileAttachmentRef {
  return { handle, filePath, displayName: handle };
}

// info 构造上下文
function makeContext(...attachments: FileAttachmentRef[]): ReadFileContext {
  return { attachments };
}

describe('fileLookup - 常量与描述', () => {
  // info 默认分页大小为 8000
  it('READ_FILE_PAGE_SIZE 应为 8000', () => {
    expect(READ_FILE_PAGE_SIZE).toBe(8000);
  });

  // info 工具描述非空
  it('READ_FILE_DESCRIPTION 应为非空字符串', () => {
    expect(READ_FILE_DESCRIPTION.length).toBeGreaterThan(0);
    expect(READ_FILE_DESCRIPTION).toContain('attached');
  });
});

describe('fileLookup - isReadFileError', () => {
  // info 错误结果返回 true
  it('应识别错误结果', () => {
    const errorResult: ReadFileResult = { error: '失败' };
    expect(isReadFileError(errorResult)).toBe(true);
  });

  // info 成功结果返回 false
  it('应识别成功结果', () => {
    const successResult: ReadFileResult = {
      text: '内容',
      totalChars: 2,
    };
    expect(isReadFileError(successResult)).toBe(false);
  });
});

describe('fileLookup - 附件查找', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 未找到附件时返回错误并附带可用清单
  it('未找到附件应返回错误并附带可用清单', async () => {
    const ctx = makeContext(
      makeAttachment('a.txt', '/tmp/a.txt'),
      makeAttachment('b.txt', '/tmp/b.txt'),
    );
    const input: ReadFileInput = { filename: 'missing.txt' };

    const result = await lookupFile(input, ctx);

    expect(isReadFileError(result)).toBe(true);
    if (isReadFileError(result)) {
      expect(result.error).toContain('missing.txt');
      expect(result.error).toContain('a.txt');
      expect(result.error).toContain('b.txt');
    }
  });

  // info 空附件清单时返回 (none)
  it('空附件清单应返回 (none) 提示', async () => {
    const ctx = makeContext();
    const input: ReadFileInput = { filename: 'any.txt' };

    const result = await lookupFile(input, ctx);

    expect(isReadFileError(result)).toBe(true);
    if (isReadFileError(result)) {
      expect(result.error).toContain('(none)');
    }
  });

  // info 找到附件后调用提取
  it('应按 handle 精确匹配附件', async () => {
    const ctx = makeContext(makeAttachment('doc.pdf', '/tmp/doc.pdf'));
    mockedExtractAttachmentText.mockResolvedValue('PDF 文本');

    const result = await lookupFile({ filename: 'doc.pdf' }, ctx);

    expect(isReadFileError(result)).toBe(false);
    expect(mockedExtractAttachmentText).toHaveBeenCalledWith(
      '/tmp/doc.pdf',
      undefined,
      expect.objectContaining({ signal: undefined }),
    );
  });
});

describe('fileLookup - 文档分页', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 短文本一次性返回，不带 nextOffset
  it('短文本应一次性返回且无 nextOffset', async () => {
    const ctx = makeContext(makeAttachment('small.txt', '/tmp/small.txt'));
    mockedExtractAttachmentText.mockResolvedValue('短文本');

    const result = await lookupFile({ filename: 'small.txt' }, ctx);

    expect(isReadFileError(result)).toBe(false);
    if (!isReadFileError(result)) {
      expect(result.text).toBe('短文本');
      expect(result.totalChars).toBe(3);
      expect(result.nextOffset).toBeUndefined();
    }
  });

  // info 长文本按默认分页大小截断并返回 nextOffset
  it('长文本应按默认分页大小截断', async () => {
    const ctx = makeContext(makeAttachment('long.txt', '/tmp/long.txt'));
    // info 构造超过分页大小的文本
    const longText = 'A'.repeat(READ_FILE_PAGE_SIZE + 100);
    mockedExtractAttachmentText.mockResolvedValue(longText);

    const result = await lookupFile({ filename: 'long.txt' }, ctx);

    expect(isReadFileError(result)).toBe(false);
    if (!isReadFileError(result)) {
      expect(result.text).toHaveLength(READ_FILE_PAGE_SIZE);
      expect(result.totalChars).toBe(longText.length);
      expect(result.nextOffset).toBe(READ_FILE_PAGE_SIZE);
    }
  });

  // info offset 指定起始位置
  it('offset 应指定起始位置', async () => {
    const ctx = makeContext(makeAttachment('paged.txt', '/tmp/paged.txt'));
    const text = '0123456789'.repeat(1000); // 10000 字符
    mockedExtractAttachmentText.mockResolvedValue(text);

    const result = await lookupFile(
      { filename: 'paged.txt', offset: 100 },
      ctx,
    );

    expect(isReadFileError(result)).toBe(false);
    if (!isReadFileError(result)) {
      expect(result.text).toBe(text.slice(100, 100 + READ_FILE_PAGE_SIZE));
      expect(result.totalChars).toBe(text.length);
      expect(result.nextOffset).toBe(100 + READ_FILE_PAGE_SIZE);
    }
  });

  // info limit 限制返回字符数
  it('limit 应限制返回字符数', async () => {
    const ctx = makeContext(makeAttachment('limited.txt', '/tmp/limited.txt'));
    const text = '0123456789'.repeat(1000);
    mockedExtractAttachmentText.mockResolvedValue(text);

    const result = await lookupFile(
      { filename: 'limited.txt', offset: 0, limit: 500 },
      ctx,
    );

    expect(isReadFileError(result)).toBe(false);
    if (!isReadFileError(result)) {
      expect(result.text).toHaveLength(500);
      expect(result.nextOffset).toBe(500);
    }
  });

  // info 末尾页不返回 nextOffset
  it('到达末尾时不应返回 nextOffset', async () => {
    const ctx = makeContext(makeAttachment('end.txt', '/tmp/end.txt'));
    const text = '0123456789'; // 10 字符
    mockedExtractAttachmentText.mockResolvedValue(text);

    const result = await lookupFile(
      { filename: 'end.txt', offset: 5, limit: 100 },
      ctx,
    );

    expect(isReadFileError(result)).toBe(false);
    if (!isReadFileError(result)) {
      expect(result.text).toBe('56789');
      expect(result.nextOffset).toBeUndefined();
    }
  });

  // info offset 超过文本长度时返回空
  it('offset 超过文本长度应返回空且无 nextOffset', async () => {
    const ctx = makeContext(makeAttachment('overflow.txt', '/tmp/overflow.txt'));
    mockedExtractAttachmentText.mockResolvedValue('短');

    const result = await lookupFile(
      { filename: 'overflow.txt', offset: 100 },
      ctx,
    );

    expect(isReadFileError(result)).toBe(false);
    if (!isReadFileError(result)) {
      expect(result.text).toBe('');
      expect(result.totalChars).toBe(1);
      expect(result.nextOffset).toBeUndefined();
    }
  });

  // info UTF-16 代理对：起始位置落在低代理项上应跳过
  it('起始位置落在低代理项上应跳过该孤立项', async () => {
    const ctx = makeContext(
      makeAttachment('emoji.txt', '/tmp/emoji.txt'),
    );
    // info U+1F600 = 😀，UTF-16 编码为 0xD83D 0xDE00
    // info offset=1 落在低代理项 0xDE00 上，应跳过到 offset=2
    const text = '😀A';
    mockedExtractAttachmentText.mockResolvedValue(text);

    const result = await lookupFile(
      { filename: 'emoji.txt', offset: 1 },
      ctx,
    );

    expect(isReadFileError(result)).toBe(false);
    if (!isReadFileError(result)) {
      // info 跳过低代理项后，从位置 2 开始读取 'A'
      expect(result.text).toBe('A');
    }
  });

  // info UTF-16 代理对：结束位置避免切断代理对
  it('结束位置应避免切断代理对', async () => {
    const ctx = makeContext(
      makeAttachment('pair.txt', '/tmp/pair.txt'),
    );
    // info 文本：ABC😀DEF，长度 7（😀 占 2 个 code unit）
    // info limit=4 时，结束位置 4 落在高代理项 0xD83D 之后，
    // info surrogateSafeEnd 应回退到 3，避免切断代理对
    const text = 'ABC😀DEF';
    mockedExtractAttachmentText.mockResolvedValue(text);

    const result = await lookupFile(
      { filename: 'pair.txt', offset: 0, limit: 4 },
      ctx,
    );

    expect(isReadFileError(result)).toBe(false);
    if (!isReadFileError(result)) {
      // info 回退后取到 'ABC'，nextOffset 为 3
      expect(result.text).toBe('ABC');
      expect(result.nextOffset).toBe(3);
    }
  });
});

describe('fileLookup - 图片 OCR', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 图片走 fileProcessingService.processImage
  it('图片应走 OCR 提取文本', async () => {
    const ctx = makeContext(makeAttachment('pic.png', '/tmp/pic.png'));
    mockedProcessImage.mockResolvedValue({ text: 'OCR 文本' });

    const result = await lookupFile({ filename: 'pic.png' }, ctx);

    expect(isReadFileError(result)).toBe(false);
    expect(mockedProcessImage).toHaveBeenCalled();
    if (!isReadFileError(result)) {
      expect(result.text).toBe('OCR 文本');
    }
  });

  // info OCR 返回空文本时显示扫描件提示
  it('OCR 返回空文本应显示扫描件提示', async () => {
    const ctx = makeContext(makeAttachment('scan.jpg', '/tmp/scan.jpg'));
    mockedProcessImage.mockResolvedValue({ text: '' });

    const result = await lookupFile({ filename: 'scan.jpg' }, ctx);

    expect(isReadFileError(result)).toBe(false);
    if (!isReadFileError(result)) {
      expect(result.text).toContain('No extractable text');
      expect(result.text).toContain('scan.jpg');
    }
  });

  // info OCR 返回空白文本时显示扫描件提示
  it('OCR 返回纯空白文本应显示扫描件提示', async () => {
    const ctx = makeContext(makeAttachment('blank.gif', '/tmp/blank.gif'));
    mockedProcessImage.mockResolvedValue({ text: '   ' });

    const result = await lookupFile({ filename: 'blank.gif' }, ctx);

    expect(isReadFileError(result)).toBe(false);
    if (!isReadFileError(result)) {
      expect(result.text).toContain('No extractable text');
    }
  });

  // info 支持各种图片扩展名
  it('应支持各种图片扩展名', async () => {
    const exts = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tiff', 'tif'];
    for (const ext of exts) {
      jest.clearAllMocks();
      const ctx = makeContext(makeAttachment(`img.${ext}`, `/tmp/img.${ext}`));
      mockedProcessImage.mockResolvedValue({ text: `${ext} 文本` });

      const result = await lookupFile({ filename: `img.${ext}` }, ctx);

      expect(isReadFileError(result)).toBe(false);
      expect(mockedProcessImage).toHaveBeenCalled();
    }
  });
});

describe('fileLookup - 音频/视频/二进制', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 音频文件返回不可读提示
  it('音频文件应返回不可读提示', async () => {
    const ctx = makeContext(makeAttachment('song.mp3', '/tmp/song.mp3'));

    const result = await lookupFile({ filename: 'song.mp3' }, ctx);

    expect(isReadFileError(result)).toBe(false);
    if (!isReadFileError(result)) {
      expect(result.text).toContain('Cannot read audio');
      expect(result.text).toContain('song.mp3');
    }
    // info 不应调用提取器
    expect(mockedExtractAttachmentText).not.toHaveBeenCalled();
  });

  // info 视频文件返回不可读提示
  it('视频文件应返回不可读提示', async () => {
    const ctx = makeContext(makeAttachment('clip.mp4', '/tmp/clip.mp4'));
    const input: ReadFileInput = { filename: 'clip.mp4' };

    const result = await lookupFile(input, ctx);

    expect(isReadFileError(result)).toBe(false);
    if (!isReadFileError(result)) {
      expect(result.text).toContain('Cannot read video');
      expect(result.text).toContain('clip.mp4');
    }
  });

  // info 不支持的二进制格式（doc/pptx）返回不可读提示
  it('不支持的二进制格式应返回不可读提示', async () => {
    const ctx = makeContext(makeAttachment('doc.pptx', '/tmp/doc.pptx'));
    mockedExtractAttachmentText.mockResolvedValue(null);

    const result = await lookupFile({ filename: 'doc.pptx' }, ctx);

    expect(isReadFileError(result)).toBe(false);
    if (!isReadFileError(result)) {
      expect(result.text).toContain('Cannot read');
      expect(result.text).toContain('unsupported file type');
    }
  });
});

describe('fileLookup - 空文本', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 提取返回空字符串时显示扫描件提示
  it('提取返回空字符串应显示扫描件提示', async () => {
    const ctx = makeContext(makeAttachment('empty.pdf', '/tmp/empty.pdf'));
    mockedExtractAttachmentText.mockResolvedValue('');

    const result = await lookupFile({ filename: 'empty.pdf' }, ctx);

    expect(isReadFileError(result)).toBe(false);
    if (!isReadFileError(result)) {
      expect(result.text).toContain('No extractable text');
      expect(result.text).toContain('empty.pdf');
    }
  });

  // info 提取返回纯空白时显示扫描件提示
  it('提取返回纯空白应显示扫描件提示', async () => {
    const ctx = makeContext(makeAttachment('blank.pdf', '/tmp/blank.pdf'));
    mockedExtractAttachmentText.mockResolvedValue('   \n\t  ');

    const result = await lookupFile({ filename: 'blank.pdf' }, ctx);

    expect(isReadFileError(result)).toBe(false);
    if (!isReadFileError(result)) {
      expect(result.text).toContain('No extractable text');
    }
  });
});

describe('fileLookup - 错误处理', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 提取异常时返回脱敏错误
  it('提取异常应返回脱敏错误消息', async () => {
    const ctx = makeContext(makeAttachment('fail.txt', '/tmp/fail.txt'));
    mockedExtractAttachmentText.mockRejectedValue(new Error('详细内部错误'));

    const result = await lookupFile({ filename: 'fail.txt' }, ctx);

    expect(isReadFileError(result)).toBe(true);
    if (isReadFileError(result)) {
      // info 错误消息不含路径和详细异常信息
      expect(result.error).toContain('Failed to read');
      expect(result.error).toContain('fail.txt');
      expect(result.error).not.toContain('/tmp/fail.txt');
      expect(result.error).not.toContain('详细内部错误');
    }
  });

  // info OCR 异常时返回脱敏错误
  it('OCR 异常应返回脱敏错误消息', async () => {
    const ctx = makeContext(makeAttachment('err.png', '/tmp/err.png'));
    mockedProcessImage.mockRejectedValue(new Error('OCR 引擎崩溃'));

    const result = await lookupFile({ filename: 'err.png' }, ctx);

    expect(isReadFileError(result)).toBe(true);
    if (isReadFileError(result)) {
      expect(result.error).toContain('Failed to read');
      expect(result.error).not.toContain('OCR 引擎崩溃');
    }
  });
});

describe('fileLookup - 取消信号', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 取消信号到达时应原样抛出
  it('提取过程中取消信号应原样抛出', async () => {
    const ctx = makeContext(makeAttachment('cancel.txt', '/tmp/cancel.txt'));
    const abortErr = new Error('Aborted');
    abortErr.name = 'AbortError';
    mockedExtractAttachmentText.mockRejectedValue(abortErr);

    const controller = new AbortController();

    await expect(
      lookupFile({ filename: 'cancel.txt' }, ctx, controller.signal),
    ).rejects.toThrow('Aborted');
  });

  // info OCR 取消信号应原样抛出
  it('OCR 取消信号应原样抛出', async () => {
    const ctx = makeContext(makeAttachment('cancel.png', '/tmp/cancel.png'));
    const abortErr = new Error('Aborted');
    abortErr.name = 'AbortError';
    mockedProcessImage.mockRejectedValue(abortErr);

    const controller = new AbortController();

    await expect(
      lookupFile({ filename: 'cancel.png' }, ctx, controller.signal),
    ).rejects.toThrow('Aborted');
  });
});

describe('fileLookup - readFileModelOutput', () => {
  // info 错误结果转换为文本
  it('错误结果应转换为文本', () => {
    const errorResult: ReadFileResult = { error: '失败信息' };
    const output = readFileModelOutput(errorResult);
    expect(output.type).toBe('text');
    expect(output.value).toBe('失败信息');
  });

  // info 无分页结果不附加提示
  it('无分页结果不应附加提示', () => {
    const successResult: ReadFileResult = {
      text: '内容',
      totalChars: 2,
    };
    const output = readFileModelOutput(successResult);
    expect(output.value).toBe('内容');
  });

  // info 有分页结果附加下一页提示
  it('有 nextOffset 应附加分页提示', () => {
    const pagedResult: ReadFileResult = {
      text: '内容',
      totalChars: 1000,
      nextOffset: 100,
    };
    const output = readFileModelOutput(pagedResult);
    expect(output.value).toContain('内容');
    expect(output.value).toContain('Showing');
    expect(output.value).toContain('offset=100');
  });
});
