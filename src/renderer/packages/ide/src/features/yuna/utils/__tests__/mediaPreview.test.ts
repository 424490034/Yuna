import {
  isMediaPreviewActive,
  isMediaPreviewPath,
  isSvgPreviewPath,
  mediaPreviewKindFromPath,
} from '../../../../../../agent-chat/src/utils/mediaPreview';

describe('renderer mediaPreview', () => {
  it('识别媒体路径与类别', () => {
    expect(mediaPreviewKindFromPath('a/b/photo.PNG')).toBe('image');
    expect(mediaPreviewKindFromPath('a/b/movie.webm')).toBe('video');
    expect(mediaPreviewKindFromPath('a/b/sound.ogg')).toBe('audio');
    expect(mediaPreviewKindFromPath('a/b/main.ts')).toBeNull();
    expect(isMediaPreviewPath('a/b/photo.jpg')).toBe(true);
    expect(isMediaPreviewPath('a/b/main.ts')).toBe(false);
  });

  it('SVG 文本模式不视为媒体预览', () => {
    expect(isSvgPreviewPath('icon.svg')).toBe(true);
    expect(isMediaPreviewActive({ filePath: 'icon.svg' })).toBe(true);
    expect(isMediaPreviewActive({ filePath: 'icon.svg', mediaAsText: true })).toBe(false);
    expect(isMediaPreviewActive({ filePath: 'photo.png', mediaAsText: true })).toBe(true);
  });
});
