/**
 * viewImageCore 纯核心单测：扩展名解析、media type 映射与
 * 压缩重编码后的格式标签语义（源格式 ≠ 展示格式时双标注）。
 */
import {
  buildImageToolResultContent,
  imageExtensionOf,
  isViewableImageExtension,
} from '../viewImageCore';

describe('imageExtensionOf / isViewableImageExtension', () => {
  it('解析扩展名并判定受支持图片', () => {
    expect(imageExtensionOf('a/b.PNG')).toBe('png');
    expect(isViewableImageExtension('a/b.jpg')).toBe(true);
    expect(isViewableImageExtension('a/b.txt')).toBe(false);
  });
});

describe('buildImageToolResultContent 格式标签', () => {
  it('未压缩：标签即源扩展名 media type', () => {
    const out = buildImageToolResultContent('shots/cover.png', 'aGk=');
    const text = out.value[0];
    if (text.type !== 'text') {
      throw new Error('首块应为文本');
    }
    expect(text.text).toContain('image/png');
    expect(text.text).not.toContain('displayed as');
  });

  it('压缩重编码：标签保留源格式并声明展示格式', () => {
    const out = buildImageToolResultContent('shots/cover.png', 'aGk=', {
      displayMediaType: 'image/jpeg',
    });
    const text = out.value[0];
    if (text.type !== 'text') {
      throw new Error('首块应为文本');
    }
    expect(text.text).toContain('image/png');
    expect(text.text).toContain('displayed as image/jpeg');
    // info 实际多模态块携带压缩后的 media type（与 base64 字节一致）
    const media = out.value[1];
    if (media.type !== 'file-data') {
      throw new Error('次块应为 file-data');
    }
    expect(media.mediaType).toBe('image/jpeg');
  });

  it('展示格式与源格式相同时不追加展示标注', () => {
    const out = buildImageToolResultContent('shots/cover.jpg', 'aGk=', {
      displayMediaType: 'image/jpeg',
    });
    const text = out.value[0];
    if (text.type !== 'text') {
      throw new Error('首块应为文本');
    }
    expect(text.text).not.toContain('displayed as');
  });

  it('mediaPath 与 displayTargets 原样透传并保留类型', () => {
    const displayTargets = ['shots/cover.png'];
    const out = buildImageToolResultContent('shots/cover.png', 'aGk=', {
      mediaPath: '/workspace/shots/cover.png',
      displayTargets,
    });

    expect(out.mediaPath).toBe('/workspace/shots/cover.png');
    expect(out.displayTargets).toBe(displayTargets);
  });

  it('未提供媒体字段时不添加额外键', () => {
    const out = buildImageToolResultContent('shots/cover.png', 'aGk=');

    expect(out.mediaPath).toBeUndefined();
    expect(out.displayTargets).toBeUndefined();
  });
});
