/**
 * 文档转换分派单测：格式识别、转换器分派、错误隔离与表格渲染。
 */
import {
  convertDocumentToMarkdown,
  detectDocumentFormat,
  escapeMarkdownCell,
  renderMarkdownTable,
  type DocumentConvertLoaders,
} from '../documentConvertCore';

/** 构造记录调用的替身转换器 */
function createLoaders(): { loaders: DocumentConvertLoaders; calls: string[] } {
  const calls: string[] = [];
  const loaders: DocumentConvertLoaders = {
    convertPdf: async () => {
      calls.push('pdf');
      return '# PDF';
    },
    convertDocx: async () => {
      calls.push('docx');
      return '# DOCX';
    },
    convertPptx: async () => {
      calls.push('pptx');
      return '# PPTX';
    },
    convertEpub: async () => {
      calls.push('epub');
      return '# EPUB';
    },
    convertXlsx: async () => {
      calls.push('xlsx');
      return '# XLSX';
    },
  };
  return { loaders, calls };
}

describe('detectDocumentFormat', () => {
  it('识别受支持扩展名', () => {
    expect(detectDocumentFormat('a.PDF')).toBe('pdf');
    expect(detectDocumentFormat('a.docx')).toBe('docx');
    expect(detectDocumentFormat('a.pptx')).toBe('pptx');
    expect(detectDocumentFormat('a.epub')).toBe('epub');
    expect(detectDocumentFormat('a.xls')).toBe('xlsx');
    expect(detectDocumentFormat('a.png')).toBeNull();
  });
});

describe('convertDocumentToMarkdown', () => {
  it('按扩展名分派到对应转换器', async () => {
    const { loaders, calls } = createLoaders();
    const formats = ['a.pdf', 'a.docx', 'a.pptx', 'a.epub', 'a.xlsx'];
    for (const filePath of formats) {
      const result = await convertDocumentToMarkdown({ filePath, loaders });
      expect(result.ok).toBe(true);
    }
    expect(calls).toEqual(['pdf', 'docx', 'pptx', 'epub', 'xlsx']);
  });

  it('不支持格式明确报错', async () => {
    const { loaders } = createLoaders();
    const result = await convertDocumentToMarkdown({ filePath: 'a.txt', loaders });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('不支持的文档格式');
  });

  it('转换器异常转为 error 不抛出', async () => {
    const { loaders } = createLoaders();
    const failing: DocumentConvertLoaders = {
      ...loaders,
      convertPdf: async () => {
        throw new Error('缺少依赖 pdfjs-dist');
      },
    };
    const result = await convertDocumentToMarkdown({ filePath: 'a.pdf', loaders: failing });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('缺少依赖');
  });
});

describe('Markdown 表格渲染', () => {
  it('转义竖线并渲染表头', () => {
    expect(escapeMarkdownCell('a|b\nc')).toBe('a\\|b c');
    expect(renderMarkdownTable([['名称', '值'], ['a|b', 1]])).toBe(
      '| 名称 | 值 |\n| --- | --- |\n| a\\|b | 1 |',
    );
  });
});
