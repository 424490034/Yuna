/**
 * 工具结果图片回放与入账外置测试：
 * - 构建器入账即外置图片 base64（内存/落库/回放同形且幂等）
 * - 回放时已外置引用降级文本，不伪装成 media 块发送
 * - 估算时结构化载荷内联图片按图片块计价，不把 base64 当文本重复计数
 */
import {
  createStructuredTurnBuilder,
  stringifyAgentAssistantPayload,
} from '../structuredAssistantCore';
import {
  buildAssistantModelMessages,
  type AssistantReplayOptions,
  type ExternalizedImagePayload,
} from '../chatHistoryReplayCore';
import { estimateHistoryTokens } from '../chatContextCore';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ModelMessage } from 'ai';
import { resolveExternalizedImageRef } from '../toolArtifactStore';
import {
  clampMessagesToImageBodyBudget,
  clampMessagesToImagePayloadLimits,
  type ProviderImageBudgetIdentity,
} from '../../../core/providerImageBudgetCore';
import { createReplayImageBudgetGuard, planReplayImageBudget } from '../replayImageBudgetCore';

const IMAGE_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/** 构造带工具结果图片的结构化 assistant 载荷 */
function buildStructuredWithImage(data: string): string {
  return stringifyAgentAssistantPayload({
    _asyncAssistant: 1,
    v: 1,
    parts: [
      {
        type: 'tool',
        toolUseId: 'call-img-1',
        name: 'view_image',
        args: {},
        result: 'ok',
        success: true,
        step: 0,
        resultStructured: [
          { type: 'text', text: '图片结果' },
          {
            type: 'image',
            source: { type: 'base64', media_type: 'image/png', data },
          },
        ],
      },
    ],
  });
}

describe('工具结果图片入账外置', () => {
  it('fillResult 入账即外置 base64 且序列化重复调用不二次外置', () => {
    const builder = createStructuredTurnBuilder({
      spillImage: () => ({ ref: '[图片已外置: .yuna/local/tool-results/t/1.image.png（128 字节）]', bytes: 128 }),
    });
    builder.pushTool('call-img-1', 'view_image', {});
    const spill = jest.fn(() => ({
      ref: '[图片已外置: .yuna/local/tool-results/t/1.image.png（128 字节）]',
      bytes: 128,
    }));
    const spillingBuilder = createStructuredTurnBuilder({ spillImage: spill });
    spillingBuilder.pushTool('call-img-1', 'view_image', {});
    spillingBuilder.fillResult('call-img-1', 'ok', true, [
      {
        type: 'image',
        source: { type: 'base64', media_type: 'image/png', data: IMAGE_BASE64 },
      },
    ]);
    const once = spillingBuilder.serialize();
    expect(spill).toHaveBeenCalledTimes(1);
    expect(once).toContain('[图片已外置:');
    expect(once).not.toContain(IMAGE_BASE64);
    // info 再次 serialize（检查点/落库多条路径）不得重复调用外置回调
    spillingBuilder.serialize();
    expect(spill).toHaveBeenCalledTimes(1);
    // info 未使用外置回调的构建器保持原样可用
    expect(builder.countToolCalls()).toBe(1);
  });
});

describe('工具结果图片回放', () => {
  it('已外置引用块降级为文本占位，不生成 media 块', () => {
    const ref = '[图片已外置: .yuna/local/tool-results/t/1.image.png（128 字节）]';
    const messages = buildAssistantModelMessages(buildStructuredWithImage(ref));
    const toolMessage = messages.find((message) => message.role === 'tool');
    expect(toolMessage).toBeDefined();
    const resultPart = (toolMessage as { content: Array<Record<string, unknown>> }).content.find(
      (part) => part.type === 'tool-result',
    ) as {
      output?: { type?: string; value?: Array<Record<string, unknown>> };
    };
    expect(resultPart.output?.type).toBe('content');
    const blocks = resultPart.output?.value ?? [];
    expect(blocks.some((block) => block.type === 'media')).toBe(false);
    const textBlocks = blocks.filter((block) => block.type === 'text');
    expect(textBlocks.map((block) => block.text).join('')).toContain('[图片已外置:');
  });

  it('内联 base64 图片块仍输出为 media 块（由发送路径提升/裁剪）', () => {
    const messages = buildAssistantModelMessages(buildStructuredWithImage(IMAGE_BASE64));
    const toolMessage = messages.find((message) => message.role === 'tool');
    const resultPart = (toolMessage as { content: Array<Record<string, unknown>> }).content.find(
      (part) => part.type === 'tool-result',
    ) as {
      output?: { type?: string; value?: Array<Record<string, unknown>> };
    };
    const media = (resultPart.output?.value ?? []).find((block) => block.type === 'media');
    expect(media?.data).toBe(IMAGE_BASE64);
    expect(media?.mediaType).toBe('image/png');
  });

  it('注入外置图片解析器时引用块恢复为 media 块（产物文件回读）', () => {
    const ref = '[图片已外置: .yuna/local/tool-results/t/1.image.webp（128 字节）]';
    const resolver = jest.fn(() => ({ data: IMAGE_BASE64, mediaType: 'image/webp' }));
    const messages = buildAssistantModelMessages(buildStructuredWithImage(ref), undefined, {
      resolveExternalizedImage: resolver,
    });
    const toolMessage = messages.find((message) => message.role === 'tool');
    const resultPart = (toolMessage as { content: Array<Record<string, unknown>> }).content.find(
      (part) => part.type === 'tool-result',
    ) as {
      output?: { type?: string; value?: Array<Record<string, unknown>> };
    };
    const media = (resultPart.output?.value ?? []).find((block) => block.type === 'media');
    expect(resolver).toHaveBeenCalledWith(ref);
    expect(media?.data).toBe(IMAGE_BASE64);
    expect(media?.mediaType).toBe('image/webp');
  });

  it('外置图片解析器返回 null 时保持文本降级（产物缺失不阻断回放）', () => {
    const ref = '[图片已外置: .yuna/local/tool-results/t/missing.image.webp（128 字节）]';
    const messages = buildAssistantModelMessages(buildStructuredWithImage(ref), undefined, {
      resolveExternalizedImage: () => null,
    });
    const toolMessage = messages.find((message) => message.role === 'tool');
    const resultPart = (toolMessage as { content: Array<Record<string, unknown>> }).content.find(
      (part) => part.type === 'tool-result',
    ) as {
      output?: { type?: string; value?: Array<Record<string, unknown>> };
    };
    const blocks = resultPart.output?.value ?? [];
    expect(blocks.some((block) => block.type === 'media')).toBe(false);
    expect(blocks.filter((block) => block.type === 'text').map((block) => block.text).join('')).toContain(ref);
  });

  it('resolveExternalizedImageRef 从工作区产物文件恢复 base64，越界路径与缺失文件返回 null', () => {
    const workspaceRoot = mkdtempSync(join(tmpdir(), 'yuna-tool-image-replay-'));
    try {
      const imageDir = join(workspaceRoot, '.yuna', 'local', 'tool-results', 'thread-1');
      mkdirSync(imageDir, { recursive: true });
      writeFileSync(join(imageDir, '1.image.webp'), Buffer.from([1, 2, 3, 4]));
      const resolved = resolveExternalizedImageRef(
        '[图片已外置: .yuna/local/tool-results/thread-1/1.image.webp（4 字节）]',
        workspaceRoot,
      );
      expect(resolved).toEqual({
        data: Buffer.from([1, 2, 3, 4]).toString('base64'),
        mediaType: 'image/webp',
      });
      expect(
        resolveExternalizedImageRef(
          '[图片已外置: .yuna/local/tool-results/thread-1/2.image.webp（4 字节）]',
          workspaceRoot,
        ),
      ).toBeNull();
      expect(
        resolveExternalizedImageRef(
          '[图片已外置: .yuna/local/tool-results/../secret.png（4 字节）]',
          workspaceRoot,
        ),
      ).toBeNull();
      expect(
        resolveExternalizedImageRef(
          '[图片已外置: .yuna/local/tool-results/thread-1/1.image.webp（4 字节）]',
          null,
        ),
      ).toBeNull();
    } finally {
      rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });
});

describe('历史估算：结构化载荷图片投影', () => {
  it('内联图片 base64 不再按文本计费，改按图片块固定档计价', () => {
    const payload = 'A'.repeat(8000);
    const withImage = estimateHistoryTokens([
      { role: 'assistant', content: buildStructuredWithImage(payload) },
    ]);
    const withoutImage = estimateHistoryTokens([
      { role: 'assistant', content: buildStructuredWithImage('') },
    ]);
    // info 8000 字符 base64 若按文本折合约 2000 tokens；投影后差值与单图固定档 256 一致
    expect(withImage - withoutImage).toBe(256);
  });

  it('已外置引用按文本计价，不再额外计图片档', () => {
    const ref = '[图片已外置: .yuna/local/tool-results/t/1.image.png（128 字节）]';
    const withRef = estimateHistoryTokens([
      { role: 'assistant', content: buildStructuredWithImage(ref) },
    ]);
    const withImage = estimateHistoryTokens([
      { role: 'assistant', content: buildStructuredWithImage('A'.repeat(8000)) },
    ]);
    expect(withRef).toBeLessThan(withImage);
  });
});

describe('历史外置图片两阶段预算回放', () => {
  /** 通用 custom openai-completions 网关身份（单图 786,432 字节 / 条数 20） */
  const customIdentity: ProviderImageBudgetIdentity = {
    vendorId: 'custom',
    apiProtocol: 'openai-completions',
    baseUrl: 'https://api.example.com/v1',
  };

  /** 构造含多个工具结果图片引用的结构化助手内容（idPrefix 区分不同助手消息） */
  function buildStructuredWithRefs(refs: readonly string[], idPrefix = 'call-ref'): string {
    return stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: refs.map((ref, index) => ({
        type: 'tool' as const,
        toolUseId: `${idPrefix}-${index}`,
        name: 'view_image',
        args: {},
        result: 'ok',
        success: true,
        step: index,
        resultStructured: [
          { type: 'text' as const, text: `图片结果${index}` },
          {
            type: 'image' as const,
            source: { type: 'base64', media_type: 'image/png', data: ref },
          },
        ],
      })),
    });
  }

  /** 在临时工作区写入外置图片产物并返回引用文本 */
  function writeArtifact(
    workspaceRoot: string,
    name: string,
    bytes: number,
    declaredBytes: number = bytes,
    ext = 'png',
  ): string {
    const dir = join(workspaceRoot, '.yuna', 'local', 'tool-results', 't');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${name}.image.${ext}`), Buffer.alloc(bytes, 7));
    return `[图片已外置: .yuna/local/tool-results/t/${name}.image.${ext}（${declaredBytes} 字节）]`;
  }

  /** 取指定 toolCallId 的工具结果内容块 */
  function toolResultBlocks(
    messages: readonly ModelMessage[],
    toolCallId: string,
  ): Array<Record<string, unknown>> {
    for (const message of messages) {
      if (message.role !== 'tool' || !Array.isArray(message.content)) continue;
      for (const part of message.content) {
        if (part.type !== 'tool-result' || part.toolCallId !== toolCallId) continue;
        const output = part.output as { type?: string; value?: unknown };
        if (output.type === 'content' && Array.isArray(output.value)) {
          return output.value as Array<Record<string, unknown>>;
        }
      }
    }
    return [];
  }

  /** 读取源码并按预期契约匹配回放接线 */
  function expectReplayWiring(): void {
    const source = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');
    expect(source).toContain('planReplayImageBudget({');
    expect(source).toContain('createReplayImageBudgetGuard(imageBudgetIdentity, replayImagePlan)');
    expect(source).toContain('if (!replayImagePlan.selected.has(occurrenceIndex))');
    expect(source).toContain('const resolved = resolveExternalizedImageRef(ref, workspaceRoot);');
    expect(source).toMatch(/replayImageGuard\.tryAccept\(occurrenceIndex, ref,/);
    // info 同轮多步工具调用：出站前按数量窗口仅保留最新少量截图，旧图改文本占位
    expect(source).toContain('clampMessagesToImageCountWindow(');
    expect(source).toContain('STEP_REQUEST_IMAGE_WINDOW');
  }

  it('两阶段预算回放：选中引用恢复 media，缺失/未选中保留带路径占位且出站 clamp 不再剔图', () => {
    const workspaceRoot = mkdtempSync(join(tmpdir(), 'yuna-replay-budget-'));
    try {
      // info 超出单图原始字节预算的旧引用（最新向最旧累计时跳过），其余两个在预算内
      const oldRef = writeArtifact(workspaceRoot, 'old', 128, 800_000);
      const validRef = writeArtifact(workspaceRoot, 'valid', 256);
      const missingRef =
        '[图片已外置: .yuna/local/tool-results/t/missing.image.png（64 字节）]';
      const assistantEarly = buildStructuredWithRefs([oldRef], 'early');
      const assistantLate = buildStructuredWithRefs([missingRef, validRef], 'late');
      // info 基线阶段记录引用顺序且不读盘
      const refs: string[] = [];
      const baselineMessages: ModelMessage[] = [
        { role: 'user', content: '开始' },
        ...buildAssistantModelMessages(assistantEarly, new Set<string>(), {
          resolveExternalizedImage: (ref) => {
            refs.push(ref);
            return null;
          },
        }),
        { role: 'user', content: '继续' },
        ...buildAssistantModelMessages(assistantLate, new Set<string>(), {
          resolveExternalizedImage: (ref) => {
            refs.push(ref);
            return null;
          },
        }),
      ];
      expect(refs).toEqual([oldRef, missingRef, validRef]);
      const plan = planReplayImageBudget({
        identity: customIdentity,
        baselineMessages,
        refs,
      });
      expect([...plan.selected].sort()).toEqual([1, 2]);
      const guard = createReplayImageBudgetGuard(customIdentity, plan);
      // info 第二阶段仅对选中引用读盘，并按实际载荷复核预算
      const resolverCalls: string[] = [];
      const replayOptions: AssistantReplayOptions = {
        resolveExternalizedImage: (ref): ExternalizedImagePayload | null => {
          resolverCalls.push(ref);
          const occurrenceIndex = refs.indexOf(ref);
          if (occurrenceIndex < 0 || !plan.selected.has(occurrenceIndex)) {
            return null;
          }
          const resolved = resolveExternalizedImageRef(ref, workspaceRoot);
          if (!resolved) return null;
          const decodedBytes = Buffer.byteLength(resolved.data, 'base64');
          return guard.tryAccept(occurrenceIndex, ref, {
            dataLength: resolved.data.length,
            decodedBytes,
          })
            ? resolved
            : null;
        },
      };
      const messages: ModelMessage[] = [
        { role: 'user', content: '开始' },
        ...buildAssistantModelMessages(assistantEarly, new Set<string>(), replayOptions),
        { role: 'user', content: '继续' },
        ...buildAssistantModelMessages(assistantLate, new Set<string>(), replayOptions),
      ];
      expect(resolverCalls).toEqual([oldRef, missingRef, validRef]);
      // info 旧引用未选中：保持带路径文本占位（不读盘恢复）
      const oldBlocks = toolResultBlocks(messages, 'early-0');
      expect(oldBlocks.some((block) => block.type === 'media')).toBe(false);
      expect(JSON.stringify(oldBlocks)).toContain(oldRef);
      // info 最新助手消息：缺失文件回退占位，有效文件恢复 media
      const missingBlocks = toolResultBlocks(messages, 'late-0');
      expect(missingBlocks.some((block) => block.type === 'media')).toBe(false);
      expect(JSON.stringify(missingBlocks)).toContain(missingRef);
      const validBlocks = toolResultBlocks(messages, 'late-1');
      const mediaBlocks = validBlocks.filter((block) => block.type === 'media');
      expect(mediaBlocks).toHaveLength(1);
      expect(mediaBlocks[0].data).toBe(Buffer.alloc(256, 7).toString('base64'));
      expect(mediaBlocks[0].mediaType).toBe('image/png');
      expect(blocksText(validBlocks)).toContain('图片结果1');
      // info 出站 clamp 不再二次剔除已恢复图片与占位文本
      const bodyClamped = clampMessagesToImageBodyBudget(messages, customIdentity);
      expect(bodyClamped).toBe(messages);
      const payloadClamped = clampMessagesToImagePayloadLimits(messages, undefined);
      expect(payloadClamped).toBe(messages);
      expect(JSON.stringify(bodyClamped)).not.toContain('[image omitted: provider image limit]');
    } finally {
      rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  /** 拼接内容块中的文本块 */
  function blocksText(blocks: readonly Record<string, unknown>[]): string {
    return blocks
      .filter((block) => block.type === 'text' && typeof block.text === 'string')
      .map((block) => String(block.text))
      .join('');
  }

  it('选中引用产物文件增长超过声明大小时守卫拒绝并回退文本占位', () => {
    const workspaceRoot = mkdtempSync(join(tmpdir(), 'yuna-replay-budget-grow-'));
    try {
      // info 实际文件 300 字节（base64 400 字符），声明仅 128 字节（base64 172 字符）
      const grownRef = writeArtifact(workspaceRoot, 'grown', 300, 128);
      const content = buildStructuredWithRefs([grownRef]);
      const refs: string[] = [];
      const baseline: ModelMessage[] = buildAssistantModelMessages(content, new Set<string>(), {
        resolveExternalizedImage: (ref) => {
          refs.push(ref);
          return null;
        },
      });
      const plan = planReplayImageBudget({
        identity: customIdentity,
        baselineMessages: baseline,
        refs,
      });
      expect(plan.selected.has(0)).toBe(true);
      const guard = createReplayImageBudgetGuard(customIdentity, plan);
      const messages = buildAssistantModelMessages(content, new Set<string>(), {
        resolveExternalizedImage: (ref) => {
          const resolved = resolveExternalizedImageRef(ref, workspaceRoot);
          if (!resolved) return null;
          const accepted = guard.tryAccept(0, ref, {
            dataLength: resolved.data.length,
            decodedBytes: Buffer.byteLength(resolved.data, 'base64'),
          });
          return accepted ? resolved : null;
        },
      });
      const blocks = toolResultBlocks(messages, 'call-ref-0');
      expect(blocks.some((block) => block.type === 'media')).toBe(false);
      expect(blocksText(blocks)).toContain(grownRef);
    } finally {
      rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  it('既有内联用户图片占用条数预算后仅最新一张外置图片恢复为 media', () => {
    const workspaceRoot = mkdtempSync(join(tmpdir(), 'yuna-replay-budget-count-'));
    try {
      const olderRef = writeArtifact(workspaceRoot, 'older', 128);
      const newerRef = writeArtifact(workspaceRoot, 'newer', 128);
      const userImage = 'data:image/png;base64,' + 'A'.repeat(40);
      // info 基线既有 19 张用户内联图片，条数预算 20 仅余 1 条
      const baselineMessages: ModelMessage[] = [
        {
          role: 'user',
          content: [
            { type: 'text', text: '看图' },
            ...Array.from({ length: 19 }, () => ({ type: 'image' as const, image: userImage })),
          ],
        },
      ];
      const refs = [olderRef, newerRef];
      const plan = planReplayImageBudget({
        identity: customIdentity,
        baselineMessages,
        refs,
      });
      expect(plan.existingImageCount).toBe(19);
      expect(plan.availableCount).toBe(1);
      expect([...plan.selected]).toEqual([1]);
      const guard = createReplayImageBudgetGuard(customIdentity, plan);
      const content = buildStructuredWithRefs([olderRef, newerRef]);
      const messages = buildAssistantModelMessages(content, new Set<string>(), {
        resolveExternalizedImage: (ref) => {
          const index = refs.indexOf(ref);
          if (index < 0 || !plan.selected.has(index)) return null;
          const resolved = resolveExternalizedImageRef(ref, workspaceRoot);
          if (!resolved) return null;
          return guard.tryAccept(index, ref, {
            dataLength: resolved.data.length,
            decodedBytes: Buffer.byteLength(resolved.data, 'base64'),
          })
            ? resolved
            : null;
        },
      });
      const olderBlocks = toolResultBlocks(messages, 'call-ref-0');
      const newerBlocks = toolResultBlocks(messages, 'call-ref-1');
      expect(olderBlocks.some((block) => block.type === 'media')).toBe(false);
      expect(blocksText(olderBlocks)).toContain(olderRef);
      expect(newerBlocks.some((block) => block.type === 'media')).toBe(true);
    } finally {
      rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  it('原始字节在单图预算内但 base64 载荷超预算时仍恢复 media 块', () => {
    const workspaceRoot = mkdtempSync(join(tmpdir(), 'yuna-replay-raw-budget-'));
    try {
      // info 原始 786,432 字节对应 base64 1,048,576 字符（大于旧 base64 判定预算），按原始字节口径应放行
      const rawBytes = 786_432;
      const ref = writeArtifact(workspaceRoot, 'boundary', rawBytes, rawBytes, 'webp');
      const content = buildStructuredWithRefs([ref], 'boundary');
      const refs: string[] = [];
      const baseline: ModelMessage[] = buildAssistantModelMessages(content, new Set<string>(), {
        resolveExternalizedImage: (item) => {
          refs.push(item);
          return null;
        },
      });
      const plan = planReplayImageBudget({
        identity: customIdentity,
        baselineMessages: baseline,
        refs,
      });
      expect([...plan.selected]).toEqual([0]);
      const guard = createReplayImageBudgetGuard(customIdentity, plan);
      const messages = buildAssistantModelMessages(content, new Set<string>(), {
        resolveExternalizedImage: (item) => {
          const resolved = resolveExternalizedImageRef(item, workspaceRoot);
          if (!resolved) return null;
          const accepted = guard.tryAccept(0, item, {
            dataLength: resolved.data.length,
            decodedBytes: Buffer.byteLength(resolved.data, 'base64'),
          });
          return accepted ? resolved : null;
        },
      });
      const blocks = toolResultBlocks(messages, 'boundary-0');
      const media = blocks.find((block) => block.type === 'media');
      expect(media?.mediaType).toBe('image/webp');
      expect((media?.data as string).length).toBe(Math.ceil(rawBytes / 3) * 4);
    } finally {
      rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  it('ideChatService 回放接线：预扫描 + 选中读盘 + 守卫复核', () => {
    expectReplayWiring();
  });
});
