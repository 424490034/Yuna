// info buildFilePartsForAttachments 测试
// info 验证附件到消息文件部件的转换：本地路径优先（file:// URL），无路径时回退 base64 data URL
import {
  buildFilePartsForAttachments,
  withComposerFilePartMeta,
  createComposerUserMessageParts,
  trimComposerDraftBoundaryBlankLines,
  createComposerAttachmentFromFile,
} from '../fileUtils';
import type { ComposerAttachment } from '../../toolRuntime/ComposerToolRuntimeProvider';
import type { ComposerSerializedDraft } from '../../types';

// info 构造测试附件
function createAttachment(
  overrides: Partial<ComposerAttachment> = {},
): ComposerAttachment {
  return {
    uid: 'file-1',
    id: 'file-1',
    name: 'test.png',
    size: 1024,
    type: 'image/png',
    ...overrides,
  };
}

// info 创建最小 File 对象（jsdom 无完整 FileReader 时使用 mock）
function createMockFile(name: string, type: string, content: string): File {
  const file = new File([content], name, { type });
  return file;
}

describe('buildFilePartsForAttachments', () => {
  // info 空附件列表返回空数组
  it('空附件列表返回空数组', async () => {
    const parts = await buildFilePartsForAttachments([]);
    expect(parts).toEqual([]);
  });

  // info 本地路径附件 → file:// URL（优先路径，不读取 File）
  it('本地路径附件转换为 file:// URL', async () => {
    const attachment = createAttachment({ path: 'C:\\Users\\test\\image.png' });
    const parts = await buildFilePartsForAttachments([attachment]);
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({
      type: 'image',
      filename: 'test.png',
      mediaType: 'image/png',
    });
    expect(parts[0].type === 'image' && parts[0].url).toContain('file://');
  });

  // info 非图片附件类型为 file
  it('非图片附件类型为 file', async () => {
    const attachment = createAttachment({
      name: 'doc.txt',
      type: 'text/plain',
      path: '/tmp/doc.txt',
    });
    const parts = await buildFilePartsForAttachments([attachment]);
    expect(parts[0]).toMatchObject({ type: 'file' });
  });

  // info 无路径无 File 引用时跳过该附件
  it('无路径且无 File 引用时跳过附件', async () => {
    const attachment = createAttachment({ path: undefined, file: undefined });
    const parts = await buildFilePartsForAttachments([attachment]);
    expect(parts).toEqual([]);
  });

  // info 无路径但有 File 引用时回退 base64 data URL
  it('无路径有 File 引用时回退 base64 data URL', async () => {
    const attachment = createAttachment({
      path: undefined,
      file: createMockFile('clip.png', 'image/png', 'clipboard-image'),
    });
    const parts = await buildFilePartsForAttachments([attachment]);
    expect(parts).toHaveLength(1);
    expect(parts[0].type === 'image' && parts[0].url).toContain('data:image/png;base64,');
  });

  // info 多个附件全部转换
  it('多个附件全部转换', async () => {
    const parts = await buildFilePartsForAttachments([
      createAttachment({ uid: 'a', id: 'a', name: 'a.png', path: '/a.png' }),
      createAttachment({ uid: 'b', id: 'b', name: 'b.txt', path: '/b.txt' }),
    ]);
    expect(parts).toHaveLength(2);
  });
});

describe('withComposerFilePartMeta', () => {
  // info 文件部件缺少 filename 时补充附件名
  it('文件部件缺少 filename 时补充附件名', () => {
    const part = { type: 'file', url: 'file:///a.png' } as const;
    const result = withComposerFilePartMeta(part, { name: 'a.png' });
    expect(result).toMatchObject({ type: 'file', filename: 'a.png' });
  });

  // info 已有 filename 时保持不变
  it('已有 filename 时保持不变', () => {
    const part = {
      type: 'file',
      url: 'file:///a.png',
      filename: 'keep.png',
    } as const;
    const result = withComposerFilePartMeta(part, { name: 'a.png' });
    expect(result).toMatchObject({ filename: 'keep.png' });
  });

  // info 非文件部件原样返回
  it('非文件部件原样返回', () => {
    const part = { type: 'text', text: 'hello' } as const;
    const result = withComposerFilePartMeta(part, { name: 'a.png' });
    expect(result).toEqual(part);
  });
});

describe('createComposerUserMessageParts / trimComposerDraftBoundaryBlankLines', () => {
  // info 草稿生成文本部件
  it('草稿生成文本部件', () => {
    const draft: ComposerSerializedDraft = { text: 'hello', tokens: [] };
    const parts = createComposerUserMessageParts(draft);
    expect(parts).toEqual([{ type: 'text', text: 'hello' }]);
  });

  // info 修剪首尾空白
  it('修剪首尾空白', () => {
    const draft: ComposerSerializedDraft = {
      text: '\n\nhello world\n\n',
      tokens: [],
    };
    const result = trimComposerDraftBoundaryBlankLines(draft);
    expect(result.text).toBe('hello world');
  });
});

describe('createComposerAttachmentFromFile', () => {
  // info File 对象转附件：保留 uid/id/name/size/type/file 引用
  it('File 对象转附件并保留 file 引用', () => {
    const file = createMockFile('doc.pdf', 'application/pdf', 'pdf-content');
    const attachment = createComposerAttachmentFromFile(file);
    expect(attachment.name).toBe('doc.pdf');
    expect(attachment.type).toBe('application/pdf');
    expect(attachment.size).toBeGreaterThan(0);
    expect(attachment.uid).toBeTruthy();
    expect(attachment.id).toBe(attachment.uid);
    expect(attachment.file).toBe(file);
  });

  // info 无本地路径时 path 字段缺省
  it('无本地路径时 path 缺省', () => {
    const file = createMockFile('note.txt', 'text/plain', 'hello');
    const attachment = createComposerAttachmentFromFile(file);
    expect(attachment.path).toBeUndefined();
  });
});
