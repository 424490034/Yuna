import {
  extractMediaPathsFromContent,
  resolveToolMediaPath,
} from '../../../../../../agent-chat/src/utils/toolMediaPreviewCore';

describe('resolveToolMediaPath', () => {
  it('优先显式 mediaPath', () => {
    expect(
      resolveToolMediaPath({
        mediaPath: 'C:/a.wav',
        name: 'speak',
        args: {},
        result: '{"filePath":"C:/b.wav"}',
      }),
    ).toBe('C:/a.wav');
  });

  it('解析 speak 结果 filePath', () => {
    expect(
      resolveToolMediaPath({
        name: 'speak',
        args: {},
        result: '{"filePath":"C:/a.wav","played":false}',
      }),
    ).toBe('C:/a.wav');
  });

  it('识别 transcribe 音频入参', () => {
    expect(
      resolveToolMediaPath({
        name: 'transcribe',
        args: { path: 'C:/a.mp3' },
        result: '{"text":"x"}',
      }),
    ).toBe('C:/a.mp3');
  });

  it('非媒体不误判', () => {
    expect(
      resolveToolMediaPath({
        name: 'ocr',
        args: { path: 'C:/a.pdf' },
        result: 'text',
      }),
    ).toBeUndefined();
  });
});

describe('extractMediaPathsFromContent', () => {
  it('提取带反斜杠的绝对音视频路径', () => {
    expect(
      extractMediaPathsFromContent(
        '路径：D:\\code\\me\\yuan-platform\\node_modules\\.cache\\a.wav。',
      ),
    ).toEqual(['D:\\code\\me\\yuan-platform\\node_modules\\.cache\\a.wav']);
  });

  it('去重并忽略相对路径', () => {
    expect(
      extractMediaPathsFromContent(
        'C:/tmp/a.mp4 C:/tmp/a.mp4 notes/b.wav',
      ),
    ).toEqual(['C:/tmp/a.mp4']);
  });
});
