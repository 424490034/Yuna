// info 浏览器截图轮次附加原语测试：路径校验、注入位置、入参隔离与一次性语义
import type { MessageContentBlock } from '../../session/sessionMessageBlocksCore';
import {
  attachScreenshotToLastUser,
  normalizeBrowserScreenshotId,
} from '../browserScreenshotCore';

// info 测试历史条目（与 IdeChatHistoryItem 的截图相关字段同形）
interface HistoryItem {
  role: 'user' | 'assistant';
  content: string;
  parts?: unknown[];
  blocks?: MessageContentBlock[];
}

// info 合法附件虚拟路径
const SHOT = '.yuna/ide-attachments/1700000000000-abc123-shot.png';

// info 构造历史条目
function item(overrides: Partial<HistoryItem> = {}): HistoryItem {
  return { role: 'user', content: '看看这个页面', ...overrides };
}

// info 构造指定长度的字符串
function text(length: number): string {
  return 'a'.repeat(length);
}

describe('normalizeBrowserScreenshotId', () => {
  it('接受 ide-attachments 下的单段文件名', () => {
    expect(normalizeBrowserScreenshotId(SHOT)).toBe(SHOT);
    expect(normalizeBrowserScreenshotId(`.yuna/ide-attachments/${text(178)}`)).toHaveLength(200);
  });

  it('拒绝非字符串与空值', () => {
    expect(normalizeBrowserScreenshotId(undefined)).toBeNull();
    expect(normalizeBrowserScreenshotId(null)).toBeNull();
    expect(normalizeBrowserScreenshotId(7)).toBeNull();
    expect(normalizeBrowserScreenshotId('')).toBeNull();
  });

  it('拒绝错误前缀与空余段', () => {
    expect(normalizeBrowserScreenshotId('.yuna/attachments/a.png')).toBeNull();
    expect(normalizeBrowserScreenshotId('shot.png')).toBeNull();
    expect(normalizeBrowserScreenshotId('.yuna/ide-attachments/')).toBeNull();
  });

  it('拒绝子目录、反斜杠与上级引用', () => {
    expect(normalizeBrowserScreenshotId('.yuna/ide-attachments/sub/a.png')).toBeNull();
    expect(normalizeBrowserScreenshotId('.yuna/ide-attachments/sub\\a.png')).toBeNull();
    expect(normalizeBrowserScreenshotId('.yuna/ide-attachments/../a.png')).toBeNull();
    expect(normalizeBrowserScreenshotId('.yuna/ide-attachments/a..b.png')).toBeNull();
  });

  it('拒绝超过 200 字符', () => {
    expect(normalizeBrowserScreenshotId(`.yuna/ide-attachments/${text(179)}`)).toBeNull();
  });
});

describe('attachScreenshotToLastUser', () => {
  it('blocks 存在时追加 image-ref 且不修改入参', () => {
    const blocks: MessageContentBlock[] = [{ type: 'text', text: '正文' }];
    const history: HistoryItem[] = [item({ blocks })];

    const next = attachScreenshotToLastUser(history, {
      featureType: 'browser',
      screenshotId: SHOT,
    });

    expect(next[0]?.blocks).toEqual([
      { type: 'text', text: '正文' },
      { type: 'image-ref', relPath: SHOT },
    ]);
    expect(history[0]?.blocks).toEqual([{ type: 'text', text: '正文' }]);
    expect(next).not.toBe(history);
  });

  it('无 blocks 时回退 parts 追加 image_ref', () => {
    const parts = [{ kind: 'text', text: '正文' }];
    const history: HistoryItem[] = [item({ parts })];

    const next = attachScreenshotToLastUser(history, {
      featureType: 'browser',
      screenshotId: SHOT,
    });

    expect(next[0]?.parts).toEqual([
      { kind: 'text', text: '正文' },
      { kind: 'image_ref', relPath: SHOT },
    ]);
    expect(history[0]?.parts).toEqual([{ kind: 'text', text: '正文' }]);
  });

  it('重复调用幂等，不重复追加', () => {
    const history: HistoryItem[] = [item()];
    const params = { featureType: 'browser' as const, screenshotId: SHOT };

    const first = attachScreenshotToLastUser(history, params);
    const second = attachScreenshotToLastUser(first, params);

    expect(second).toEqual(first);
    expect(second[0]?.parts).toEqual([{ kind: 'image_ref', relPath: SHOT }]);
  });

  it('只附加到最后一条 user 消息', () => {
    const history: HistoryItem[] = [
      item({ content: '第一条' }),
      item({ role: 'assistant', content: '回答' }),
      item({ content: '最后一条' }),
    ];

    const next = attachScreenshotToLastUser(history, {
      featureType: 'browser',
      screenshotId: SHOT,
    });

    expect(next[0]?.parts).toBeUndefined();
    expect(next[2]?.parts).toEqual([{ kind: 'image_ref', relPath: SHOT }]);
  });

  it('非 browser 特性不附加', () => {
    const history: HistoryItem[] = [item()];
    for (const featureType of ['app', 'terminal', 'wallpaper', undefined] as const) {
      expect(attachScreenshotToLastUser(history, { featureType, screenshotId: SHOT })).toBe(
        history,
      );
    }
  });

  it('非法截图标识不附加', () => {
    const history: HistoryItem[] = [item()];
    expect(
      attachScreenshotToLastUser(history, {
        featureType: 'browser',
        screenshotId: '.yuna/attachments/a.png',
      }),
    ).toBe(history);
  });

  it('续跑/目标续跑/重启续跑轮不附加', () => {
    const history: HistoryItem[] = [item()];
    const base = { featureType: 'browser' as const, screenshotId: SHOT };
    expect(attachScreenshotToLastUser(history, { ...base, continuation: true })).toBe(history);
    expect(attachScreenshotToLastUser(history, { ...base, goalContinuation: true })).toBe(
      history,
    );
    expect(attachScreenshotToLastUser(history, { ...base, resumeTranscript: true })).toBe(
      history,
    );
  });

  it('无 user 消息时原样返回', () => {
    const history: HistoryItem[] = [item({ role: 'assistant', content: '回答' })];
    expect(
      attachScreenshotToLastUser(history, { featureType: 'browser', screenshotId: SHOT }),
    ).toBe(history);
  });
});
