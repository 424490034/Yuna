import { render } from '@testing-library/react';
import type { TFunction } from '../../../../../../../agent-chat/src/i18n';
import { MediaAttachmentView } from '../../../../../../../agent-chat/src/components/panel/media/MediaAttachmentView';

const t = ((key: string) => key) as unknown as TFunction;

describe('MediaAttachmentView 音视频', () => {
  it('音频渲染 controls 播放器且不自动播放', () => {
    const { container } = render(
      <MediaAttachmentView
        item={{ key: 'a', path: 'C:/a.wav', kind: 'audio', label: 'a.wav' }}
        loading={false}
        src="blob:audio"
        error={null}
        t={t}
      />,
    );
    const audio = container.querySelector('audio');
    expect(audio).not.toBeNull();
    expect(audio?.getAttribute('src')).toBe('blob:audio');
    expect(audio?.hasAttribute('controls')).toBe(true);
    expect(audio?.hasAttribute('autoplay')).toBe(false);
    expect(audio?.getAttribute('preload')).toBe('metadata');
  });

  it('视频渲染 controls 播放器且不自动播放', () => {
    const { container } = render(
      <MediaAttachmentView
        item={{ key: 'v', path: 'C:/a.mp4', kind: 'video', label: 'a.mp4' }}
        loading={false}
        src="blob:video"
        error={null}
        t={t}
      />,
    );
    const video = container.querySelector('video');
    expect(video).not.toBeNull();
    expect(video?.getAttribute('src')).toBe('blob:video');
    expect(video?.hasAttribute('controls')).toBe(true);
    expect(video?.hasAttribute('autoplay')).toBe(false);
    expect(video?.getAttribute('preload')).toBe('metadata');
  });

  it('失败时回退媒体芯片', () => {
    const { container } = render(
      <MediaAttachmentView
        item={{ key: 'a', path: 'C:/a.wav', kind: 'audio', label: 'a.wav' }}
        loading={false}
        src={null}
        error="token-failed"
        t={t}
      />,
    );
    expect(container.querySelector('audio')).toBeNull();
    expect(container.textContent).toContain('agent.media.unreadable');
  });
});
