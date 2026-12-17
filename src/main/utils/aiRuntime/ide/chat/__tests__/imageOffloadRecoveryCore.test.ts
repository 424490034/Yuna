/**
 * @jest-environment node
 */
/**
 * imageOffloadRecoveryCore 用例：图片占位错误字段读取与最旧图片历史占位。
 */
import {
  extractRequestErrorFailureFields,
  IMAGE_OFFLOAD_REQUIRED_CODE,
  offloadOldestHistoryImages,
  type OffloadableHistoryItem,
} from '../imageOffloadRecoveryCore';
import { IMAGE_OMISSION_TEXT } from '../../../core/providerImageBudgetClampCore';
import {
  parseAgentAssistantPayload,
  stringifyAgentAssistantPayload,
  type AgentAssistantPayload,
} from '../structuredAssistantCore';

/** 构造结构化助手消息（含两个工具结果，各自携带图片块） */
function buildAssistantHistoryItem(): OffloadableHistoryItem {
  const payload: AgentAssistantPayload = {
    _asyncAssistant: 1,
    v: 1,
    parts: [
      {
        type: 'tool',
        toolUseId: 'call-1',
        name: 'read',
        args: { file: 'a.png' },
        result: 'screenshot a',
        resultStructured: [
          { type: 'text', text: 'screenshot a' },
          { type: 'image', source: { type: 'base64', data: 'AAA', media_type: 'image/png' } },
        ],
        success: true,
        step: 1,
      },
      {
        type: 'text',
        text: '中间说明',
        step: 1,
      },
      {
        type: 'tool',
        toolUseId: 'call-2',
        name: 'read',
        args: { file: 'b.png' },
        result: 'screenshot b',
        resultStructured: [
          { type: 'image', source: { type: 'base64', data: 'BBB', media_type: 'image/png' } },
          { type: 'text', text: '尾部保留' },
        ],
        success: true,
        step: 2,
      },
    ],
  };
  return {
    role: 'assistant',
    content: stringifyAgentAssistantPayload(payload),
  };
}

describe('imageOffloadRecoveryCore 错误字段读取', () => {
  it('读取直接挂载在错误对象上的 code 与 offloadImages', () => {
    const error = Object.assign(new Error('图片超限'), {
      code: IMAGE_OFFLOAD_REQUIRED_CODE,
      offloadImages: 2,
    });
    expect(extractRequestErrorFailureFields(error)).toEqual({
      code: IMAGE_OFFLOAD_REQUIRED_CODE,
      offloadImages: 2,
    });
  });

  it('递归读取 failure 与 cause 链上的字段', () => {
    const nested = new Error('外层错误', {
      cause: {
        failure: { code: IMAGE_OFFLOAD_REQUIRED_CODE, offloadImages: 3 },
      },
    });
    expect(extractRequestErrorFailureFields(nested)).toEqual({
      code: IMAGE_OFFLOAD_REQUIRED_CODE,
      offloadImages: 3,
    });
  });

  it('解析响应体 JSON 文本中的字段', () => {
    const error = Object.assign(new Error('bad request'), {
      responseBody: JSON.stringify({
        error: { code: IMAGE_OFFLOAD_REQUIRED_CODE, offloadImages: 1 },
      }),
    });
    expect(extractRequestErrorFailureFields(error)).toEqual({
      code: IMAGE_OFFLOAD_REQUIRED_CODE,
      offloadImages: 1,
    });
  });

  it('错误文案含占位数量提示时可推断错误码与数量', () => {
    const error = new Error(
      'request image budget exceeded; 4 more oldest occurrence(s) must be offloaded.',
    );
    expect(extractRequestErrorFailureFields(error)).toEqual({
      code: IMAGE_OFFLOAD_REQUIRED_CODE,
      offloadImages: 4,
    });
  });

  it('非法数量忽略且普通错误不产出字段', () => {
    const error = Object.assign(new Error('normal'), {
      code: 'SOMETHING_ELSE',
      offloadImages: 0,
    });
    expect(extractRequestErrorFailureFields(error)).toEqual({ code: 'SOMETHING_ELSE' });
    expect(extractRequestErrorFailureFields(new Error('network'))).toEqual({});
    expect(extractRequestErrorFailureFields(null)).toEqual({});
  });
});

describe('imageOffloadRecoveryCore 最旧图片占位', () => {
  it('无数量或非正数量时原样返回且不改条目', () => {
    const history: OffloadableHistoryItem[] = [
      {
        role: 'user',
        content: '看图',
        blocks: [{ type: 'image-ref', relPath: 'attachments/a.png' }],
      },
    ];
    for (const count of [0, -1, 1.5, Number.NaN]) {
      const out = offloadOldestHistoryImages(history, count);
      expect(out.offloaded).toBe(0);
      expect(out.history[0]).toBe(history[0]);
    }
  });

  it('按历史顺序占位 user 附件图片（blocks 优先，多图按数量截断）', () => {
    const history: OffloadableHistoryItem[] = [
      {
        role: 'user',
        content: '第一张',
        blocks: [
          { type: 'text', text: '第一张' },
          { type: 'image-ref', relPath: 'attachments/1.png' },
          { type: 'image-ref', relPath: 'attachments/2.png' },
        ],
      },
      {
        role: 'assistant',
        content: '收到',
      },
      {
        role: 'user',
        content: '第二张',
        parts: [
          { kind: 'image_ref', relPath: 'attachments/3.png' },
          { kind: 'image_ref', relPath: 'attachments/4.png' },
        ],
      },
    ];
    const out = offloadOldestHistoryImages(history, 3);
    expect(out.offloaded).toBe(3);
    const first = out.history[0];
    expect(first).not.toBe(history[0]);
    expect(first.blocks).toEqual([
      { type: 'text', text: '第一张' },
    ]);
    expect(first.content).toBe(`第一张\n${IMAGE_OMISSION_TEXT}\n${IMAGE_OMISSION_TEXT}`);
    // 未命中的助手条目保持原引用
    expect(out.history[1]).toBe(history[1]);
    const third = out.history[2];
    expect(third).not.toBe(history[2]);
    expect(third.parts).toEqual([{ kind: 'image_ref', relPath: 'attachments/4.png' }]);
    expect(third.content).toBe(`第二张\n${IMAGE_OMISSION_TEXT}`);
    // 原入参未被修改
    expect(history[0].blocks).toHaveLength(3);
    expect(history[2].parts).toHaveLength(2);
  });

  it('无 blocks 时回退 parts 读取，并同步追加 modelContent 占位', () => {
    const history: OffloadableHistoryItem[] = [
      {
        role: 'user',
        content: '带图',
        modelContent: '模型文本',
        parts: [
          { kind: 'image_ref', relPath: 'attachments/a.png' },
          { kind: 'text', text: '保留分片' },
        ],
      },
    ];
    const out = offloadOldestHistoryImages(history, 1);
    expect(out.offloaded).toBe(1);
    expect(out.history[0].parts).toEqual([{ kind: 'text', text: '保留分片' }]);
    expect(out.history[0].content).toBe(`带图\n${IMAGE_OMISSION_TEXT}`);
    expect(out.history[0].modelContent).toBe(`模型文本\n${IMAGE_OMISSION_TEXT}`);
  });

  it('占位工具结果多模态图片，保留文本块与工具配对字段', () => {
    const history: OffloadableHistoryItem[] = [buildAssistantHistoryItem()];
    const out = offloadOldestHistoryImages(history, 1);
    expect(out.offloaded).toBe(1);
    const item = out.history[0];
    expect(item).not.toBe(history[0]);
    const payload = parseAgentAssistantPayload(item.content);
    expect(payload).not.toBeNull();
    const firstTool = payload?.parts[0];
    expect(firstTool && firstTool.type === 'tool' ? firstTool.toolUseId : undefined).toBe('call-1');
    expect(
      firstTool && firstTool.type === 'tool' ? firstTool.resultStructured : undefined,
    ).toEqual([
      { type: 'text', text: 'screenshot a' },
      { type: 'text', text: IMAGE_OMISSION_TEXT },
    ]);
    const secondTool = payload?.parts[2];
    expect(
      secondTool && secondTool.type === 'tool' ? secondTool.resultStructured : undefined,
    ).toEqual([
      { type: 'image', source: { type: 'base64', data: 'BBB', media_type: 'image/png' } },
      { type: 'text', text: '尾部保留' },
    ]);
  });

  it('兼容旧 user 图片块形态（type=image）占位并保留占位文本块', () => {
    const history: OffloadableHistoryItem[] = [
      {
        role: 'user',
        content: '旧记录图片',
        blocks: [{ type: 'image', source: { type: 'base64', data: 'OLD' } }],
      },
    ];
    const out = offloadOldestHistoryImages(history, 1);
    expect(out.offloaded).toBe(1);
    expect(out.history[0].blocks).toEqual([{ type: 'text', text: IMAGE_OMISSION_TEXT }]);
    expect(out.history[0].content).toContain(IMAGE_OMISSION_TEXT);
  });

  it('跨 user 与工具结果按请求顺序占位，且已占位图片不重复计数', () => {
    const history: OffloadableHistoryItem[] = [
      {
        role: 'user',
        content: '先看图',
        blocks: [{ type: 'image-ref', relPath: 'attachments/u.png' }],
        // 旧记录同时携带 parts 镜像：占位后 blocks 保持非空，避免回退 parts 重新内联图片
        parts: [{ kind: 'image_ref', relPath: 'attachments/u.png' }],
      },
      buildAssistantHistoryItem(),
    ];
    const out = offloadOldestHistoryImages(history, 2);
    expect(out.offloaded).toBe(2);
    // blocks 仅含图片时保留占位文本块，防止发送装配回退 parts 重新内联图片
    expect(out.history[0].blocks).toEqual([{ type: 'text', text: IMAGE_OMISSION_TEXT }]);
    const payload = parseAgentAssistantPayload(out.history[1].content);
    const firstTool = payload?.parts[0];
    expect(
      firstTool && firstTool.type === 'tool' ? firstTool.resultStructured : undefined,
    ).toEqual([
      { type: 'text', text: 'screenshot a' },
      { type: 'text', text: IMAGE_OMISSION_TEXT },
    ]);
    const secondTool = payload?.parts[2];
    expect(
      secondTool && secondTool.type === 'tool' ? secondTool.resultStructured : undefined,
    ).toEqual([
      { type: 'image', source: { type: 'base64', data: 'BBB', media_type: 'image/png' } },
      { type: 'text', text: '尾部保留' },
    ]);
    // 再次占位只处理剩余的最旧图片，已占位文本不重复计数
    const again = offloadOldestHistoryImages(out.history, 1);
    expect(again.offloaded).toBe(1);
    const againPayload = parseAgentAssistantPayload(again.history[1].content);
    const againSecondTool = againPayload?.parts[2];
    expect(
      againSecondTool && againSecondTool.type === 'tool'
        ? againSecondTool.resultStructured
        : undefined,
    ).toEqual([
      { type: 'text', text: IMAGE_OMISSION_TEXT },
      { type: 'text', text: '尾部保留' },
    ]);
    expect(offloadOldestHistoryImages(again.history, 1).offloaded).toBe(0);
  });

  it('请求数量超过实际图片数时占位全部并返回实际数量', () => {
    const history: OffloadableHistoryItem[] = [buildAssistantHistoryItem()];
    const out = offloadOldestHistoryImages(history, 10);
    expect(out.offloaded).toBe(2);
    const payload = parseAgentAssistantPayload(out.history[0].content);
    const firstTool = payload?.parts[0];
    expect(
      firstTool && firstTool.type === 'tool' ? firstTool.resultStructured : undefined,
    ).toEqual([
      { type: 'text', text: 'screenshot a' },
      { type: 'text', text: IMAGE_OMISSION_TEXT },
    ]);
    const secondTool = payload?.parts[2];
    expect(
      secondTool && secondTool.type === 'tool' ? secondTool.resultStructured : undefined,
    ).toEqual([
      { type: 'text', text: IMAGE_OMISSION_TEXT },
      { type: 'text', text: '尾部保留' },
    ]);
  });

  it('忽略畸形结构化助手消息与纯文本助手消息', () => {
    const history: OffloadableHistoryItem[] = [
      { role: 'assistant', content: '普通助手文本' },
      { role: 'assistant', content: '{"_asyncAssistant":1,"v":1,"parts":[{"type":"tool"}]}' },
    ];
    const out = offloadOldestHistoryImages(history, 2);
    expect(out.offloaded).toBe(0);
    expect(out.history[0]).toBe(history[0]);
    expect(out.history[1]).toBe(history[1]);
  });
});
