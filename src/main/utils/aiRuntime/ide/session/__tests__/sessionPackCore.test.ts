/**
 * 会话打包/解包核心单测
 * 覆盖往返一致、附件引用策略、损坏包与缺失附件告警。
 */
import {
  createSessionPack,
  openSessionPack,
  SESSION_PACK_MAGIC,
  SESSION_PACK_VERSION,
  SessionPackError,
} from '../sessionPackCore';
import type { CreateSessionPackInput } from '../sessionPackTypes';

/** 构造基础会话打包输入 */
function createInput(): CreateSessionPackInput {
  return {
    session: {
      threadId: 'thread-100',
      title: '会话打包单测',
      createdAt: 1_700_000_000_000,
      workspaceKey: 'workspace-a',
      snapshotId: 'snapshot-1',
    },
    entries: [
      { id: 'e1', kind: 'message', parentId: null, content: '你好' },
      { id: 'e2', kind: 'message', parentId: 'e1', content: '收到' },
    ],
    attachments: [
      {
        id: 'att-1',
        name: '截图.png',
        ref: 'attachment://att-1',
        mimeType: 'image/png',
        sizeBytes: 12,
      },
    ],
  };
}

/** 捕获会话包错误 */
function captureError(run: () => unknown): SessionPackError {
  try {
    run();
  } catch (error) {
    if (error instanceof SessionPackError) return error;
    throw error;
  }
  throw new Error('预期抛出 SessionPackError');
}

describe('sessionPackCore 往返与格式', () => {
  it('创建后读回会话、条目与附件完全一致', () => {
    const created = createSessionPack(createInput());
    const opened = openSessionPack(created.text);

    expect(opened.payload).toEqual(created.payload);
    expect(opened.payload.session.threadId).toBe('thread-100');
    expect(opened.payload.entries).toHaveLength(2);
    expect(opened.payload.attachments[0].mode).toBe('reference');
    expect(opened.checksum).toBe(created.checksum);
    expect(opened.formatVersion).toBe(SESSION_PACK_VERSION);
  });

  it('密封文本为版本头、载荷、校验值三段', () => {
    const created = createSessionPack(createInput());
    const lines = created.text.split('\n');

    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(`${SESSION_PACK_MAGIC}/${SESSION_PACK_VERSION}`);
    expect(lines[2]).toBe(`sha256:${created.checksum}`);
    expect(created.text).not.toContain('attachment://att-1');
  });

  it('附件默认引用而不内联，显式内联时保留内容', () => {
    const reference = createSessionPack(createInput());
    expect(reference.payload.attachments[0].mode).toBe('reference');
    expect(reference.payload.attachments[0].dataBase64).toBeUndefined();

    const inline = createSessionPack({
      ...createInput(),
      attachments: [
        {
          id: 'att-2',
          name: 'note.txt',
          mode: 'inline',
          dataBase64: Buffer.from('内联内容', 'utf8').toString('base64'),
        },
      ],
    });
    expect(inline.payload.attachments[0].mode).toBe('inline');
    expect(
      Buffer.from(inline.payload.attachments[0].dataBase64 ?? '', 'base64').toString('utf8'),
    ).toBe('内联内容');
  });
});

describe('sessionPackCore 错误与告警', () => {
  it('载荷被篡改时报告校验和不匹配', () => {
    const created = createSessionPack(createInput());
    const lines = created.text.split('\n');
    const payload = lines[1];
    const changed = `${payload.slice(0, 4)}${payload[4] === 'A' ? 'B' : 'A'}${payload.slice(5)}`;
    const error = captureError(() => openSessionPack([lines[0], changed, lines[2]].join('\n')));

    expect(error.code).toBe('CHECKSUM_MISMATCH');
    expect(error.message).toContain('校验');
  });

  it('版本不兼容时报告可读错误', () => {
    const created = createSessionPack(createInput());
    const lines = created.text.split('\n');
    lines[0] = `${SESSION_PACK_MAGIC}/999`;
    const error = captureError(() => openSessionPack(lines.join('\n')));

    expect(error.code).toBe('UNSUPPORTED_VERSION');
    expect(error.message).toContain('999');
  });

  it('引用附件不可用时给出缺失告警但导入成功', () => {
    const created = createSessionPack(createInput());
    const opened = openSessionPack(created.text, {
      isAttachmentAvailable: () => false,
    });

    expect(opened.payload.session.threadId).toBe('thread-100');
    expect(opened.warnings).toHaveLength(1);
    expect(opened.warnings[0].code).toBe('MISSING_ATTACHMENT');
    expect(opened.warnings[0].attachmentId).toBe('att-1');
    expect(opened.warnings[0].message).toContain('截图.png');
  });

  it('引用模式缺少引用地址时拒绝打包', () => {
    const input = createInput();
    const error = captureError(() =>
      createSessionPack({
        ...input,
        attachments: [{ id: 'att-3', name: '无引用.txt' }],
      }),
    );

    expect(error.code).toBe('ATTACHMENT_REFERENCE_MISSING');
  });

  it('内联模式缺少内容时拒绝打包', () => {
    const input = createInput();
    const error = captureError(() =>
      createSessionPack({
        ...input,
        attachments: [{ id: 'att-4', name: '空内联.txt', mode: 'inline' }],
      }),
    );

    expect(error.code).toBe('ATTACHMENT_DATA_MISSING');
  });
});
