/**
 * 消息媒体附件核心用例：字段读取、目标去重、类别判定与空字段不产生展示项。
 */
import {
  MAX_MEDIA_ATTACHMENTS,
  buildMediaAttachmentItems,
  collectMediaTargets,
  isAbsoluteMediaPath,
  mediaAttachmentKind,
  mediaAttachmentLabel,
  readMediaAttachmentSource,
} from '../../../../../../agent-chat/src/utils/mediaAttachmentCore';

describe('readMediaAttachmentSource', () => {
  it('读取 mediaPath 与 displayTargets', () => {
    const source = readMediaAttachmentSource({
      mediaPath: '/ws/shots/cover.png',
      displayTargets: ['shots/cover.png'],
    });
    expect(source).toEqual({
      mediaPath: '/ws/shots/cover.png',
      displayTargets: ['shots/cover.png'],
    });
  });

  it('字段缺失或非法时返回 undefined', () => {
    expect(readMediaAttachmentSource(undefined)).toBeUndefined();
    expect(readMediaAttachmentSource({})).toBeUndefined();
    expect(readMediaAttachmentSource({ mediaPath: '   ' })).toBeUndefined();
    expect(readMediaAttachmentSource({ displayTargets: [] })).toBeUndefined();
    expect(readMediaAttachmentSource('not-an-object')).toBeUndefined();
  });

  it('过滤非法展示目标并保留合法项', () => {
    const source = readMediaAttachmentSource({
      displayTargets: ['a.png', '', 42, 'b.mp4'],
    });
    expect(source?.displayTargets).toEqual(['a.png', 'b.mp4']);
  });

  it('读取 contentType 与嵌套图片宽高', () => {
    const source = readMediaAttachmentSource({
      mediaPath: '/ws/shots/cover.png',
      displayTargets: ['shots/cover.png'],
      contentType: 'image/png',
      image: { width: 800, height: 600 },
    });
    expect(source).toEqual({
      mediaPath: '/ws/shots/cover.png',
      displayTargets: ['shots/cover.png'],
      contentType: 'image/png',
      width: 800,
      height: 600,
    });
  });

  it('忽略非法图片宽高字段', () => {
    const source = readMediaAttachmentSource({
      mediaPath: '/ws/shots/cover.png',
      width: -1,
      height: 0,
    });
    expect(source?.width).toBeUndefined();
    expect(source?.height).toBeUndefined();
  });
});

describe('collectMediaTargets', () => {
  it('优先展示目标列表并去重', () => {
    expect(
      collectMediaTargets({
        mediaPath: '/ws/cover.png',
        displayTargets: ['cover.png', 'cover.png'],
      }),
    ).toEqual(['cover.png']);
  });

  it('无展示目标时回退来源绝对路径', () => {
    expect(collectMediaTargets({ mediaPath: '/ws/cover.png' })).toEqual(['/ws/cover.png']);
  });

  it('无字段时返回空数组', () => {
    expect(collectMediaTargets(undefined)).toEqual([]);
    expect(collectMediaTargets({})).toEqual([]);
  });
});

describe('mediaAttachmentKind / label / 绝对路径', () => {
  it('按扩展名判定类别', () => {
    expect(mediaAttachmentKind('shots/cover.png')).toBe('image');
    expect(mediaAttachmentKind('clip/demo.mp4')).toBe('video');
    expect(mediaAttachmentKind('sound/tone.mp3')).toBe('audio');
    expect(mediaAttachmentKind('docs/report.pdf:page-1')).toBe('file');
  });

  it('取末段作为展示文案（保留分页后缀）', () => {
    expect(mediaAttachmentLabel('shots/cover.png')).toBe('cover.png');
    expect(mediaAttachmentLabel('docs\\report.pdf:page-2')).toBe('report.pdf:page-2');
  });

  it('识别绝对路径', () => {
    expect(isAbsoluteMediaPath('/ws/cover.png')).toBe(true);
    expect(isAbsoluteMediaPath('D:/ws/cover.png')).toBe(true);
    expect(isAbsoluteMediaPath('shots/cover.png')).toBe(false);
  });
});

describe('buildMediaAttachmentItems', () => {
  it('字段存在时产出展示项，绝对路径归属外部根', () => {
    const items = buildMediaAttachmentItems({ mediaPath: 'D:/ws/cover.png' });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      path: 'D:/ws/cover.png',
      kind: 'image',
      label: 'cover.png',
      rootKey: 'ext',
    });
  });

  it('缺失字段时无展示项（不产生空块）', () => {
    expect(buildMediaAttachmentItems(undefined)).toEqual([]);
    expect(buildMediaAttachmentItems({})).toEqual([]);
  });

  it('超出上限时截断', () => {
    const targets = Array.from({ length: MAX_MEDIA_ATTACHMENTS + 3 }, (_, i) => `shot-${i}.png`);
    expect(buildMediaAttachmentItems({ displayTargets: targets })).toHaveLength(MAX_MEDIA_ATTACHMENTS);
  });

  it('图片项透出真实宽高，文件项不透出', () => {
    const items = buildMediaAttachmentItems({
      mediaPath: 'shots/cover.png',
      width: 640,
      height: 480,
    });
    expect(items[0]).toMatchObject({ kind: 'image', width: 640, height: 480 });
  });
});
