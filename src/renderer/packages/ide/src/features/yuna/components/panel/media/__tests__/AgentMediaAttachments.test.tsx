/**
 * 消息媒体附件组件结构用例：存在字段展示、缺失无块、不可读降级。
 */
import { render } from '@testing-library/react';
import type { TFunction } from '../../../../../../../../agent-chat/src/i18n';
import type { MediaAttachmentItem } from '../../../../../../../../agent-chat/src/utils/mediaAttachmentCore';
import { AgentMediaAttachments } from '../../../../../../../../agent-chat/src/components/panel/media/AgentMediaAttachments';
import { MediaAttachmentView } from '../../../../../../../../agent-chat/src/components/panel/media/MediaAttachmentView';

/** 构造媒体展示项 */
function makeItem(overrides: Partial<MediaAttachmentItem> = {}): MediaAttachmentItem {
  return {
    key: 'shots/cover.png',
    path: 'shots/cover.png',
    kind: 'image',
    label: 'cover.png',
    ...overrides,
  };
}

/** 测试用翻译：覆盖不可读文案与图片尺寸模板，其余原样回传键名 */
const t: TFunction = (key, params) => {
  if (key === 'agent.media.unreadable') {
    return `媒体不可读：${String(params?.name ?? '')}`;
  }
  if (key === 'agent.read.imageSize') {
    return `${String(params?.width ?? '')} × ${String(params?.height ?? '')}`;
  }
  return key;
};

describe('MediaAttachmentView', () => {
  it('图片可读时渲染缩略图', () => {
    const { container } = render(
      <MediaAttachmentView
        item={makeItem()}
        loading={false}
        src="http://127.0.0.1:9/api/media?token=t"
        error={null}
        t={t}
      />,
    );
    const img = container.querySelector<HTMLImageElement>('.ref-msg-media-thumb-img');
    expect(img?.getAttribute('src')).toBe('http://127.0.0.1:9/api/media?token=t');
    expect(container.querySelector('.ref-msg-media-thumb-label')?.textContent).toBe('cover.png');
  });

  it('图片有真实宽高时显示尺寸标签', () => {
    const { container } = render(
      <MediaAttachmentView
        item={makeItem({ width: 640, height: 480 })}
        loading={false}
        src="http://127.0.0.1:9/api/media?token=t"
        error={null}
        t={t}
      />,
    );
    expect(container.querySelector('.ref-msg-media-thumb-meta')?.textContent).toBe('640 × 480');
  });

  it('图片有真实宽高时按最终尺寸占位', () => {
    const { container } = render(
      <MediaAttachmentView
        item={makeItem({ width: 640, height: 480 })}
        loading={false}
        src="http://127.0.0.1:9/api/media?token=t"
        error={null}
        t={t}
      />,
    );
    const img = container.querySelector<HTMLImageElement>('.ref-msg-media-thumb-img');
    expect(img?.getAttribute('width')).toBe('640');
    expect(img?.getAttribute('height')).toBe('480');
  });

  it('图片缺少宽高时不写死尺寸', () => {
    const { container } = render(
      <MediaAttachmentView
        item={makeItem()}
        loading={false}
        src="http://127.0.0.1:9/api/media?token=t"
        error={null}
        t={t}
      />,
    );
    const img = container.querySelector<HTMLImageElement>('.ref-msg-media-thumb-img');
    expect(img?.hasAttribute('width')).toBe(false);
    expect(img?.hasAttribute('height')).toBe(false);
  });

  it('图片缺少宽高时不显示尺寸标签', () => {
    const { container } = render(
      <MediaAttachmentView
        item={makeItem()}
        loading={false}
        src="http://127.0.0.1:9/api/media?token=t"
        error={null}
        t={t}
      />,
    );
    expect(container.querySelector('.ref-msg-media-thumb-meta')).toBeNull();
  });

  it('图片不可读时显示降级文案', () => {
    const { container } = render(
      <MediaAttachmentView item={makeItem()} loading={false} src={null} error="not-found" t={t} />,
    );
    expect(container.querySelector('.ref-msg-media-chip.is-error')).not.toBeNull();
    expect(container.querySelector('.ref-msg-media-chip-label')?.textContent).toBe('媒体不可读：cover.png');
    expect(container.querySelector('.ref-msg-media-thumb-img')).toBeNull();
  });

  it('图片加载中显示加载态', () => {
    const { container } = render(
      <MediaAttachmentView item={makeItem()} loading src={null} error={null} t={t} />,
    );
    expect(container.querySelector('.ref-msg-media-chip.is-loading')).not.toBeNull();
  });

  it('文件产物渲染芯片（无缩略图）', () => {
    const { container } = render(
      <MediaAttachmentView
        item={makeItem({ kind: 'file', path: 'docs/report.pdf', label: 'report.pdf' })}
        loading={false}
        src={null}
        error={null}
        t={t}
      />,
    );
    expect(container.querySelector('.ref-msg-media-chip')).not.toBeNull();
    expect(container.querySelector('.ref-msg-media-chip-label')?.textContent).toBe('report.pdf');
    expect(container.querySelector('.ref-msg-media-thumb-img')).toBeNull();
  });
});

describe('AgentMediaAttachments', () => {
  it('无媒体字段时不渲染任何节点', () => {
    const { container } = render(<AgentMediaAttachments />);
    expect(container.querySelector('.ref-msg-media-strip')).toBeNull();
    expect(container.childElementCount).toBe(0);
  });
});
