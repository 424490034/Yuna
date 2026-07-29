/**
 * 图片生成状态判断函数测试
 */
import {
  isImageGenerationPending,
  hasDeliveredImageGenerationResult,
} from './image-generation-status';
import type { RawMessage, ToolStatus } from '../../stores/chat';

/* ── 辅助构造 ── */

/** 构造基础消息 */
function msg(overrides: Partial<RawMessage> = {}): RawMessage {
  return {
    role: 'assistant',
    content: '',
    timestamp: Date.now(),
    ...overrides,
  };
}

/** 构造工具状态 */
function tool(overrides: Partial<ToolStatus> = {}): ToolStatus {
  return {
    name: 'image_generate',
    status: 'running',
    updatedAt: Date.now(),
    ...overrides,
  };
}

/** 构造包含 image_generate tool_use 的助手消息 */
function assistantWithImageGenerateTool(
  toolId = 'tool-1',
  timestamp?: number,
): RawMessage {
  return msg({
    role: 'assistant',
    content: [
      {
        type: 'tool_use' as const,
        id: toolId,
        name: 'image_generate',
        input: { prompt: '生成一张风景图' },
      },
    ],
    timestamp,
  });
}

/** 构造包含图片内容块的助手消息（已交付结果） */
function assistantWithImageContent(timestamp?: number): RawMessage {
  return msg({
    role: 'assistant',
    content: [
      {
        type: 'image' as const,
        source: {
          type: 'url',
          media_type: 'image/png',
          url: 'http://example.com/image.png',
        },
      },
    ],
    timestamp,
  });
}

/** 构造包含 _attachedFiles 图片的助手消息 */
function assistantWithAttachedImage(timestamp?: number): RawMessage {
  return msg({
    role: 'assistant',
    content: [
      { type: 'text' as const, text: '图片已生成完毕' },
    ],
    _attachedFiles: [
      { fileName: 'result.png', mimeType: 'image/png', fileSize: 1024, preview: null },
    ],
    timestamp,
  });
}

/** 构造异步图片任务启动消息（toolresult, image_generate） */
function asyncTaskStartMessage(
  taskId: string,
  timestamp?: number,
): RawMessage {
  return msg({
    role: 'toolresult',
    toolName: 'image_generate',
    content: `Background task started for image generation (${taskId})`,
    timestamp,
  });
}

/** 构造异步图片任务完成消息（user, [Inter-session message]） */
function asyncTaskCompleteMessage(
  taskId: string,
  timestamp?: number,
): RawMessage {
  return msg({
    role: 'user',
    content: `[Inter-session message] Image generation complete sourceSession=image_generate:${taskId}`,
    timestamp,
  });
}

/** 构造 toolresult role=message 带 mediaUrl 的交付消息 */
function toolResultMessageDelivered(mediaUrl: string, timestamp?: number): RawMessage {
  return msg({
    role: 'toolresult',
    toolName: 'message',
    content: '图片已生成',
    details: { mediaUrl },
    timestamp,
  });
}

/** 构造普通文本助手消息（无工具调用） */
function assistantTextMessage(text: string, timestamp?: number): RawMessage {
  return msg({
    role: 'assistant',
    content: [{ type: 'text' as const, text }],
    timestamp,
  });
}

/* ── 测试：isImageGenerationPending ── */

describe('isImageGenerationPending', () => {
  const now = Date.now();

  it('空消息列表且无 streaming 工具时返回 false', () => {
    expect(isImageGenerationPending([], [], now)).toBe(false);
  });

  it('无图片生成工具调用且无 streaming 工具时返回 false', () => {
    const messages = [msg({ role: 'user', content: '你好' })];
    expect(isImageGenerationPending(messages, [], now)).toBe(false);
  });

  it('有 image_generate 工具调用且无结果时返回 true', () => {
    const messages = [
      msg({ role: 'user', content: '生成一张图', timestamp: now - 10_000 }),
      assistantWithImageGenerateTool('tool-1', now - 5_000),
    ];
    expect(isImageGenerationPending(messages, [], now)).toBe(true);
  });

  it('有 image_generate 工具调用但已通过图片内容块交付结果时返回 false', () => {
    const messages = [
      msg({ role: 'user', content: '生成一张图', timestamp: now - 10_000 }),
      assistantWithImageGenerateTool('tool-1', now - 5_000),
      assistantWithImageContent(now),
    ];
    expect(isImageGenerationPending(messages, [], now)).toBe(false);
  });

  it('有 image_generate 工具调用但已通过 _attachedFiles 交付结果时返回 false', () => {
    const messages = [
      msg({ role: 'user', content: '生成一张图', timestamp: now - 10_000 }),
      assistantWithImageGenerateTool('tool-1', now - 5_000),
      assistantWithAttachedImage(now),
    ];
    expect(isImageGenerationPending(messages, [], now)).toBe(false);
  });

  it('有 image_generate 工具调用但已通过 toolresult message 交付结果时返回 false', () => {
    const messages = [
      msg({ role: 'user', content: '生成一张图', timestamp: now - 10_000 }),
      assistantWithImageGenerateTool('tool-1', now - 5_000),
      toolResultMessageDelivered('http://example.com/result.png', now),
    ];
    expect(isImageGenerationPending(messages, [], now)).toBe(false);
  });

  it('超时后返回 false（超过 195 秒）', () => {
    const farPast = now - 200_000; // 200 秒前
    const messages = [
      msg({ role: 'user', content: '生成一张图', timestamp: farPast }),
      assistantWithImageGenerateTool('tool-1', farPast),
    ];
    expect(isImageGenerationPending(messages, [], now)).toBe(false);
  });

  it('刚好在超时范围内返回 true（未超过 195 秒）', () => {
    const nearPast = now - 100_000; // 100 秒前
    const messages = [
      msg({ role: 'user', content: '生成一张图', timestamp: nearPast }),
      assistantWithImageGenerateTool('tool-1', nearPast),
    ];
    expect(isImageGenerationPending(messages, [], now)).toBe(true);
  });

  it('无工具调用但 streaming 中有运行中的 image_generate 工具时返回 true', () => {
    const messages = [msg({ role: 'user', content: '生成一张图', timestamp: now - 5_000 })];
    const streamingTools = [
      tool({ name: 'image_generate', status: 'running', updatedAt: now - 1_000 }),
    ];
    expect(isImageGenerationPending(messages, streamingTools, now)).toBe(true);
  });

  it('streaming 工具状态为 completed 时返回 false', () => {
    const messages = [msg({ role: 'user', content: '生成一张图', timestamp: now - 5_000 })];
    const streamingTools = [
      tool({ name: 'image_generate', status: 'completed', updatedAt: now - 1_000 }),
    ];
    expect(isImageGenerationPending(messages, streamingTools, now)).toBe(false);
  });

  it('streaming 工具已过期（超过 195 秒）时返回 false', () => {
    const messages = [msg({ role: 'user', content: '生成一张图', timestamp: now - 200_000 })];
    const streamingTools = [
      tool({ name: 'image_generate', status: 'running', updatedAt: now - 200_000 }),
    ];
    expect(isImageGenerationPending(messages, streamingTools, now)).toBe(false);
  });

  it('异步任务启动但未完成时返回 true', () => {
    const taskId = '550e8400-e29b-41d4-a716-446655440000';
    const messages = [
      msg({ role: 'user', content: '生成一张图', timestamp: now - 10_000 }),
      asyncTaskStartMessage(taskId, now - 5_000),
    ];
    expect(isImageGenerationPending(messages, [], now)).toBe(true);
  });

  it('异步任务完成时返回 false', () => {
    const taskId = '550e8400-e29b-41d4-a716-446655440000';
    const messages = [
      msg({ role: 'user', content: '生成一张图', timestamp: now - 10_000 }),
      asyncTaskStartMessage(taskId, now - 5_000),
      asyncTaskCompleteMessage(taskId, now),
    ];
    expect(isImageGenerationPending(messages, [], now)).toBe(false);
  });

  it('异步任务有交付图片时返回 false', () => {
    const taskId = '550e8400-e29b-41d4-a716-446655440000';
    const messages = [
      msg({ role: 'user', content: '生成一张图', timestamp: now - 10_000 }),
      asyncTaskStartMessage(taskId, now - 5_000),
      assistantWithImageContent(now),
    ];
    expect(isImageGenerationPending(messages, [], now)).toBe(false);
  });

  it('工具调用后有终态文本回复（非图片生成状态文案）时返回 false', () => {
    const messages = [
      msg({ role: 'user', content: '生成一张图', timestamp: now - 10_000 }),
      assistantWithImageGenerateTool('tool-1', now - 5_000),
      assistantTextMessage('图片无法生成，请稍后重试', now),
    ];
    expect(isImageGenerationPending(messages, [], now)).toBe(false);
  });

  it('工具调用后有图片生成状态文案时仍返回 true（未交付）', () => {
    const messages = [
      msg({ role: 'user', content: '生成一张图', timestamp: now - 10_000 }),
      assistantWithImageGenerateTool('tool-1', now - 5_000),
      assistantTextMessage('图片正在生成中…', now),
    ];
    expect(isImageGenerationPending(messages, [], now)).toBe(true);
  });

  it('无时间戳任务在 30 秒保守等待后超时返回 false', () => {
    const farPast = now - 40_000; // 40 秒前
    const messages = [
      msg({ role: 'user', content: '生成一张图', timestamp: farPast }),
      // 异步任务无时间戳
      asyncTaskStartMessage('550e8400-e29b-41d4-a716-446655440000'),
    ];
    expect(isImageGenerationPending(messages, [], now)).toBe(false);
  });
});

/* ── 测试：hasDeliveredImageGenerationResult ── */

describe('hasDeliveredImageGenerationResult', () => {
  const now = Date.now();

  it('空消息列表时返回 false', () => {
    expect(hasDeliveredImageGenerationResult([])).toBe(false);
  });

  it('无图片生成工具调用时返回 false', () => {
    const messages = [
      msg({ role: 'user', content: '你好', timestamp: now }),
      msg({ role: 'assistant', content: '你好！有什么可以帮你的？', timestamp: now }),
    ];
    expect(hasDeliveredImageGenerationResult(messages)).toBe(false);
  });

  it('有图片生成工具调用但无结果交付时返回 false', () => {
    const messages = [
      msg({ role: 'user', content: '生成一张图', timestamp: now - 10_000 }),
      assistantWithImageGenerateTool('tool-1', now - 5_000),
    ];
    expect(hasDeliveredImageGenerationResult(messages)).toBe(false);
  });

  it('有图片生成工具调用且已通过图片内容块交付结果时返回 true', () => {
    const messages = [
      msg({ role: 'user', content: '生成一张图', timestamp: now - 10_000 }),
      assistantWithImageGenerateTool('tool-1', now - 5_000),
      assistantWithImageContent(now),
    ];
    expect(hasDeliveredImageGenerationResult(messages)).toBe(true);
  });

  it('有图片生成工具调用且已通过 _attachedFiles 交付时返回 true', () => {
    const messages = [
      msg({ role: 'user', content: '生成一张图', timestamp: now - 10_000 }),
      assistantWithImageGenerateTool('tool-1', now - 5_000),
      assistantWithAttachedImage(now),
    ];
    expect(hasDeliveredImageGenerationResult(messages)).toBe(true);
  });

  it('有图片生成工具调用且已通过 toolresult message 交付时返回 true', () => {
    const messages = [
      msg({ role: 'user', content: '生成一张图', timestamp: now - 10_000 }),
      assistantWithImageGenerateTool('tool-1', now - 5_000),
      toolResultMessageDelivered('http://example.com/result.png', now),
    ];
    expect(hasDeliveredImageGenerationResult(messages)).toBe(true);
  });

  it('异步任务启动后且有助手消息交付图片时返回 true', () => {
    const taskId = '550e8400-e29b-41d4-a716-446655440000';
    const messages = [
      msg({ role: 'user', content: '生成一张图', timestamp: now - 10_000 }),
      asyncTaskStartMessage(taskId, now - 5_000),
      assistantWithImageContent(now),
    ];
    expect(hasDeliveredImageGenerationResult(messages)).toBe(true);
  });

  it('异步任务启动后但无任何交付时返回 false', () => {
    const taskId = '550e8400-e29b-41d4-a716-446655440000';
    const messages = [
      msg({ role: 'user', content: '生成一张图', timestamp: now - 10_000 }),
      asyncTaskStartMessage(taskId, now - 5_000),
    ];
    expect(hasDeliveredImageGenerationResult(messages)).toBe(false);
  });
});