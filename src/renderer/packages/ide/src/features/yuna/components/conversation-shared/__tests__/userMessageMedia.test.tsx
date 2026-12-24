/**
 * 用户气泡媒体回放测试：已发送图片/音视频均渲染紧凑芯片（点击预览，
 * 不在气泡上方展开缩略图或内联播放器），且媒体文件不再重复出现在文本 chip 中；
 * 无媒体段时不渲染媒体条。
 */

import { fireEvent, render } from '@testing-library/react';
import { UserMessageBubble } from '../../../../../../../agent-chat/src/components/conversation-shared/UserMessageBubble';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import type { UserMessagePart } from '../../../../../../../agent-chat/src/utils/messageParts';

// info 文件图标依赖 react-dom/server（测试环境缺 MessageChannel），替换为占位
jest.mock('../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
  FileTypeIcon: () => null,
  isRasterImageRelPath: () => false,
  fileTypeIconHtmlForRelPath: () => '',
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
  it('视频文件段渲染紧凑芯片，点击触发预览入口且不展开内联播放器', () => {
    const onFileClick = jest.fn();
    const { container } = renderBubble(
      [
        { kind: 'file_ref', relPath: 'clips/demo.mp4' },
        { kind: 'text', text: '看这个' },
      ],
      onFileClick
    );

    const chip = container.querySelector('.ref-msg-user-media .ref-msg-media-chip');
    expect(chip).not.toBeNull();
    expect(container.querySelector('.ref-msg-media-video video')).toBeNull();
    // info 媒体段已从文本 chip 中移除，正文只保留文字
    expect(container.querySelector('.ref-inline-file-chip')).toBeNull();
    expect(container.textContent).toContain('看这个');

    fireEvent.click(chip as Element);
    expect(onFileClick).toHaveBeenCalledWith('clips/demo.mp4');
  });

  it('录音文件段渲染紧凑芯片，点击触发预览入口且不展开内联播放器', () => {
    const onFileClick = jest.fn();
    const { container } = renderBubble([{ kind: 'file_ref', relPath: 'voice/note.mp3' }], onFileClick);

    const chip = container.querySelector('.ref-msg-user-media .ref-msg-media-chip');
    expect(chip).not.toBeNull();
    expect(container.querySelector('.ref-msg-media-audio audio')).toBeNull();

    fireEvent.click(chip as Element);
    expect(onFileClick).toHaveBeenCalledWith('voice/note.mp3');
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
