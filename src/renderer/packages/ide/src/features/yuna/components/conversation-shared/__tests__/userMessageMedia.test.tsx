/**
 * 用户气泡媒体回放测试：已发送图片渲染紧凑芯片（点击预览，不展开缩略图占位）、
 * 音视频渲染内联播放器，且媒体文件不再重复出现在文本 chip 中；无媒体段时不渲染媒体条。
 */

import { fireEvent, render } from '@testing-library/react';
import { UserMessageBubble } from '../UserMessageBubble';
import { I18nProvider } from '../../../i18n/I18nContext';
import type { UserMessagePart } from '../../../utils/messageParts';

// info 文件图标依赖 react-dom/server（测试环境缺 MessageChannel），替换为占位
jest.mock('../../common/fileTypeIcons', () => ({
  FileTypeIcon: () => null,
  isRasterImageRelPath: () => false,
  fileTypeIconHtmlForRelPath: () => '',
}));

// info 预览 token 依赖宿主 Shell；测试直接返回可播放地址
jest.mock('../../../hooks/useOptionalMediaPreviewToken', () => ({
  useOptionalMediaPreviewToken: () => ({
    loading: false,
    src: 'http://127.0.0.1:9/api/media?token=t',
    mime: null,
    size: null,
    error: null,
  }),
}));

/** 渲染用户气泡（包 i18n Provider 以满足媒体项文案） */
function renderBubble(parts: UserMessagePart[], onFileClick: (path: string) => void = () => undefined) {
  return render(
    <I18nProvider>
      <UserMessageBubble content="" parts={parts} onFileClick={onFileClick} />
    </I18nProvider>
  );
}

describe('UserMessageBubble 媒体回放', () => {
  it('视频文件段渲染内联 video 播放器，且不走文本 chip', () => {
    const { container } = renderBubble([
      { kind: 'file_ref', relPath: 'clips/demo.mp4' },
      { kind: 'text', text: '看这个' },
    ]);
    const video = container.querySelector('.ref-msg-media-video video');
    expect(video).not.toBeNull();
    expect(video?.getAttribute('controls')).not.toBeNull();
    expect(video?.getAttribute('src')).toBe('http://127.0.0.1:9/api/media?token=t');
    // info 媒体段已从文本 chip 中移除，正文只保留文字
    expect(container.querySelector('.ref-inline-file-chip')).toBeNull();
    expect(container.textContent).toContain('看这个');
  });

  it('录音文件段渲染内联 audio 播放器', () => {
    const { container } = renderBubble([{ kind: 'file_ref', relPath: 'voice/note.mp3' }]);
    const audio = container.querySelector('.ref-msg-media-audio audio');
    expect(audio).not.toBeNull();
    expect(audio?.getAttribute('controls')).not.toBeNull();
  });

  it('图片文件段渲染紧凑芯片，点击触发预览入口且不展开缩略图', () => {
    const onFileClick = jest.fn();
    const { container } = renderBubble([{ kind: 'file_ref', relPath: 'shots/cover.png' }], onFileClick);

    const chip = container.querySelector('.ref-msg-user-media .ref-msg-media-chip');
    expect(chip).not.toBeNull();
    expect(container.querySelector('.ref-msg-media-thumb-img')).toBeNull();
    expect(container.querySelector('.ref-inline-file-chip')).toBeNull();

    fireEvent.click(chip as Element);
    expect(onFileClick).toHaveBeenCalledWith('shots/cover.png');
  });

  it('无媒体段时不渲染媒体条', () => {
    const { container } = renderBubble([{ kind: 'text', text: '纯文本' }]);
    expect(container.querySelector('.ref-msg-user-media')).toBeNull();
  });
});
