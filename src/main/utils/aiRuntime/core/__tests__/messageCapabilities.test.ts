// info P0-1: stripUnsupportedMedia 测试
// info 验证根据模型能力剥离消息中不支持的媒体内容
import type { ModelMessage } from 'ai';
import { stripUnsupportedMedia } from '../messageCapabilities';
import type { ModelCapabilities } from '../attachmentRouterTypes';

// info 全能模型能力（图片+文件都支持）
const ALL_CAPS: ModelCapabilities = {
  supportsImages: true,
  supportsFiles: true,
};

// info 仅支持图片，不支持文件
const IMAGE_ONLY_CAPS: ModelCapabilities = {
  supportsImages: true,
  supportsFiles: false,
};

// info 不支持任何媒体（纯文本模型）
const TEXT_ONLY_CAPS: ModelCapabilities = {
  supportsImages: false,
  supportsFiles: false,
};

// info 细粒度能力：支持图片和 PDF，不支持音频/视频/文档
const FINE_GRAINED_CAPS: ModelCapabilities = {
  supportsImages: true,
  supportsFiles: true,
  nativeFileSupport: {
    images: true,
    pdf: true,
    audio: false,
    video: false,
    documents: false,
  },
};

describe('stripUnsupportedMedia', () => {
  // info 字符串 content 不受影响
  it('should leave string content untouched', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '你好，有什么可以帮你？' },
    ];
    const result = stripUnsupportedMedia(messages, TEXT_ONLY_CAPS);
    // info 元素引用保持不变（map 返回新数组，但未变更的元素保持原引用）
    expect(result[0]).toBe(messages[0]);
    expect(result[1]).toBe(messages[1]);
  });

  // info 模型支持图片时，ImagePart 保留
  it('should keep image parts when model supports images', () => {
    const messages: ModelMessage[] = [
      {
        role: 'user',
        content: [
          { type: 'text', text: '看这张图' },
          { type: 'image', image: 'data:image/png;base64,xxx', mediaType: 'image/png' },
        ],
      },
    ];
    const result = stripUnsupportedMedia(messages, ALL_CAPS);
    // info 无剥离时元素引用不变
    expect(result[0]).toBe(messages[0]);
  });

  // info 模型不支持图片时，ImagePart 被剥离，保留文本
  it('should strip image parts when model does not support images', () => {
    const messages: ModelMessage[] = [
      {
        role: 'user',
        content: [
          { type: 'text', text: '看这张图' },
          { type: 'image', image: 'data:image/png;base64,xxx', mediaType: 'image/png' },
        ],
      },
    ];
    const result = stripUnsupportedMedia(messages, TEXT_ONLY_CAPS);
    expect(result).not.toBe(messages);
    const content = result[0].content as unknown[];
    expect(content).toHaveLength(1);
    expect(content[0]).toEqual({ type: 'text', text: '看这张图' });
  });

  // info 模型不支持文件时，FilePart 被剥离
  it('should strip file parts when model does not support files', () => {
    const messages: ModelMessage[] = [
      {
        role: 'user',
        content: [
          { type: 'text', text: '查看文档' },
          { type: 'file', data: 'data:application/pdf;base64,xxx', mediaType: 'application/pdf' },
        ],
      },
    ];
    const result = stripUnsupportedMedia(messages, IMAGE_ONLY_CAPS);
    const content = result[0].content as unknown[];
    expect(content).toHaveLength(1);
    expect(content[0]).toEqual({ type: 'text', text: '查看文档' });
  });

  // info 剥离后 content 为空时，填充占位文本
  it('should add placeholder text when content becomes empty after stripping', () => {
    const messages: ModelMessage[] = [
      {
        role: 'user',
        content: [
          { type: 'image', image: 'data:image/png;base64,xxx', mediaType: 'image/png' },
        ],
      },
    ];
    const result = stripUnsupportedMedia(messages, TEXT_ONLY_CAPS);
    const content = result[0].content as unknown[];
    expect(content).toHaveLength(1);
    expect(content[0]).toHaveProperty('type', 'text');
    expect((content[0] as { text: string }).text).toContain('附件已省略');
  });

  // info 细粒度能力：支持图片但不支持音频
  it('should strip audio files when nativeFileSupport.audio is false', () => {
    const messages: ModelMessage[] = [
      {
        role: 'user',
        content: [
          { type: 'text', text: '听这段录音' },
          { type: 'file', data: 'data:audio/mpeg;base64,xxx', mediaType: 'audio/mpeg' },
        ],
      },
    ];
    const result = stripUnsupportedMedia(messages, FINE_GRAINED_CAPS);
    const content = result[0].content as unknown[];
    expect(content).toHaveLength(1);
    expect(content[0]).toEqual({ type: 'text', text: '听这段录音' });
  });

  // info 细粒度能力：支持 PDF
  it('should keep PDF when nativeFileSupport.pdf is true', () => {
    const messages: ModelMessage[] = [
      {
        role: 'user',
        content: [
          { type: 'file', data: 'data:application/pdf;base64,xxx', mediaType: 'application/pdf' },
        ],
      },
    ];
    const result = stripUnsupportedMedia(messages, FINE_GRAINED_CAPS);
    // info 无剥离时元素引用不变
    expect(result[0]).toBe(messages[0]);
  });

  // info 多条消息混合处理
  it('should handle mixed messages with different media types', () => {
    const messages: ModelMessage[] = [
      {
        role: 'user',
        content: [
          { type: 'text', text: '第一张图' },
          { type: 'image', image: 'data:image/png;base64,aaa', mediaType: 'image/png' },
        ],
      },
      { role: 'assistant', content: '收到' },
      {
        role: 'user',
        content: [
          { type: 'image', image: 'data:image/jpeg;base64,bbb', mediaType: 'image/jpeg' },
          { type: 'text', text: '第二张图' },
        ],
      },
    ];
    const result = stripUnsupportedMedia(messages, TEXT_ONLY_CAPS);
    // info 第一条：文本保留，图片剥离
    const c1 = result[0].content as unknown[];
    expect(c1).toHaveLength(1);
    expect(c1[0]).toEqual({ type: 'text', text: '第一张图' });
    // info 第二条：字符串 content 不变
    expect(result[1]).toBe(messages[1]);
    // info 第三条：图片剥离，文本保留
    const c3 = result[2].content as unknown[];
    expect(c3).toHaveLength(1);
    expect(c3[0]).toEqual({ type: 'text', text: '第二张图' });
  });

  // info 无媒体变更时保持原引用（性能优化）
  it('should preserve reference when no media is stripped', () => {
    const messages: ModelMessage[] = [
      {
        role: 'user',
        content: [
          { type: 'text', text: '纯文本' },
        ],
      },
    ];
    const result = stripUnsupportedMedia(messages, TEXT_ONLY_CAPS);
    expect(result[0]).toBe(messages[0]);
  });

  // info 未声明 mediaType 的 ImagePart 按默认图片类型处理
  it('should treat image part without mediaType as image', () => {
    const messages: ModelMessage[] = [
      {
        role: 'user',
        content: [
          { type: 'image', image: 'data:image/png;base64,xxx' },
        ],
      },
    ];
    const result = stripUnsupportedMedia(messages, TEXT_ONLY_CAPS);
    const content = result[0].content as unknown[];
    expect(content).toHaveLength(1);
    expect(content[0]).toHaveProperty('type', 'text');
  });

  // info 空消息列表
  it('should handle empty message list', () => {
    const result = stripUnsupportedMedia([], TEXT_ONLY_CAPS);
    expect(result).toEqual([]);
  });
});
