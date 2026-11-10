import {
  MEDIA_TOKEN_TTL_MS,
  clearMediaTokensForTest,
  issueMediaToken,
  mediaMimeForPath,
  mediaPreviewKindFromPath,
  parseByteRange,
  resolveMediaToken,
} from '../mediaAccessCore';

describe('mediaAccessCore', () => {
  beforeEach(() => {
    clearMediaTokensForTest();
  });

  it('识别图片/音频/视频媒体格式', () => {
    expect(mediaPreviewKindFromPath('a.PNG')).toBe('image');
    expect(mediaPreviewKindFromPath('a.jpeg')).toBe('image');
    expect(mediaPreviewKindFromPath('a.svg')).toBe('image');
    expect(mediaPreviewKindFromPath('a.mp3')).toBe('audio');
    expect(mediaPreviewKindFromPath('a.oga')).toBe('audio');
    expect(mediaPreviewKindFromPath('a.mp4')).toBe('video');
    expect(mediaPreviewKindFromPath('a.webm')).toBe('video');
    expect(mediaPreviewKindFromPath('a.ts')).toBeNull();
    expect(mediaPreviewKindFromPath('a.mov')).toBeNull();
  });

  it('按扩展名返回可播放 MIME（未知格式返回 null）', () => {
    expect(mediaMimeForPath('D:/a/b.JPG')).toBe('image/jpeg');
    expect(mediaMimeForPath('D:/a/b.svg')).toBe('image/svg+xml');
    expect(mediaMimeForPath('D:/a/b.webm')).toBe('video/webm');
    expect(mediaMimeForPath('D:/a/b.oga')).toBe('audio/ogg');
    expect(mediaMimeForPath('D:/a/b.txt')).toBeNull();
  });

  it('解析单段 Range（含开放结尾与后缀范围）', () => {
    expect(parseByteRange(undefined, 1000)).toBeNull();
    expect(parseByteRange('bytes=0-99', 1000)).toEqual({ start: 0, end: 99 });
    expect(parseByteRange('bytes=100-', 1000)).toEqual({ start: 100, end: 999 });
    expect(parseByteRange('bytes=-120', 1000)).toEqual({ start: 880, end: 999 });
    expect(parseByteRange('bytes=0-9999', 1000)).toEqual({ start: 0, end: 999 });
  });

  it('拒绝多段/非法/越界 Range', () => {
    expect(parseByteRange('bytes=0-1,4-5', 1000)).toBeNull();
    expect(parseByteRange('items=0-1', 1000)).toBeNull();
    expect(parseByteRange('bytes=abc-def', 1000)).toBeNull();
    expect(parseByteRange('bytes=1000-', 1000)).toBeNull();
    expect(parseByteRange('bytes=-0', 1000)).toBeNull();
  });

  it('token 绑定窗口、路径与 MIME，并按 TTL 过期', () => {
    const issued = issueMediaToken(
      { absPath: 'D:/a.png', mime: 'image/png', size: 12, winId: 'w1' },
      { now: 1000, createId: () => 'tok-1' }
    );
    expect(issued.token).toBe('tok-1');
    expect(issued.expiresAt).toBe(1000 + MEDIA_TOKEN_TTL_MS);
    expect(resolveMediaToken('tok-1', { winId: 'w1', now: 1001 })).toMatchObject({
      absPath: 'D:/a.png',
      mime: 'image/png',
      size: 12,
    });
    expect(resolveMediaToken('tok-1', { winId: 'w2', now: 1001 })).toBeNull();
    expect(resolveMediaToken('tok-1', { winId: 'w1', now: 1000 + MEDIA_TOKEN_TTL_MS + 1 })).toBeNull();
  });
});
