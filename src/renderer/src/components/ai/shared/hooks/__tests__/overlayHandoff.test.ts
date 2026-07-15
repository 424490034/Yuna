// info overlay 交接确定性测试 — 验证流式 overlay → DB parts 的确定性交接
// info 直接测试 useV2RenderingPipeline 的合并逻辑（提取为纯函数）
// info 验证：overlay 活跃时覆盖 DB parts，overlay 释放后 DB 成为唯一真相源

import type { YuanMessagePart } from '../../types/parts';
import type { YuanUIMessage } from '../../types/message';

// info 合并逻辑 — 同步自 useV2RenderingPipeline 的 useMemo 合并策略
// info 第一遍填充 DB parts，第二遍 overlay 覆盖（仅当有内容时）
function mergePartsWithOverlay(
  uiMessages: YuanUIMessage[],
  overlay: Record<string, YuanMessagePart[]>,
): Record<string, YuanMessagePart[]> {
  const next: Record<string, YuanMessagePart[]> = {};

  // info 第一遍：填充 DB parts
  for (const m of uiMessages) {
    next[m.id] = (m.parts ?? []) as YuanMessagePart[];
  }

  // info 第二遍：流式 overlay 覆盖（仅当有内容时）
  for (const messageId of Object.keys(next)) {
    const live = overlay[messageId];
    if (live?.length) {
      next[messageId] = live;
    }
  }

  return next;
}

// info 构建测试用的 DB 消息
function makeDbMessage(
  id: string,
  parts: YuanMessagePart[],
): YuanUIMessage {
  return {
    id,
    role: 'assistant',
    content: '',
    parts,
    metadata: { status: 'success' },
    createdAt: Date.now(),
    updatedAt: Date.now(),
  } as YuanUIMessage;
}

// info 构建测试用的 text part
function makeTextPart(id: string, text: string): YuanMessagePart {
  return {
    id,
    type: 'text',
    text,
    timestamp: Date.now(),
  } as YuanMessagePart;
}

// info 构建测试用的 reasoning part
function makeReasoningPart(id: string, text: string): YuanMessagePart {
  return {
    id,
    type: 'reasoning',
    text,
    timestamp: Date.now(),
  } as YuanMessagePart;
}

describe('overlay → DB 交接确定性', () => {
  // info 用例 1：overlay 覆盖 DB parts 时，渲染使用 overlay parts
  test('overlay 存在且非空时应覆盖 DB parts', () => {
    // info DB 中消息有 text part
    const dbParts = [makeTextPart('db-1', 'DB 文本')];
    const uiMessages = [makeDbMessage('msg-1', dbParts)];

    // info overlay 中有不同的 parts（流式数据）
    const overlayParts = [
      makeReasoningPart('overlay-1', '推理中'),
      makeTextPart('overlay-2', '流式文本'),
    ];
    const overlay: Record<string, YuanMessagePart[]> = {
      'msg-1': overlayParts,
    };

    const merged = mergePartsWithOverlay(uiMessages, overlay);

    // info 验证：overlay parts 完全覆盖 DB parts
    expect(merged['msg-1']).toBe(overlayParts);
    expect(merged['msg-1']).toHaveLength(2);
    expect(merged['msg-1']).not.toBe(dbParts);
  });

  // info 用例 2：overlay 释放后，渲染回退到 DB parts（确定性交接）
  test('overlay 释放后应回退到 DB parts', () => {
    const dbParts = [makeTextPart('db-1', 'DB 持久化文本')];
    const uiMessages = [makeDbMessage('msg-1', dbParts)];

    // info 阶段 1：overlay 活跃
    const overlayActive: Record<string, YuanMessagePart[]> = {
      'msg-1': [makeTextPart('overlay-1', '流式文本')],
    };
    const mergedDuringStream = mergePartsWithOverlay(uiMessages, overlayActive);
    expect(mergedDuringStream['msg-1'][0]).toEqual(
      expect.objectContaining({ id: 'overlay-1', text: '流式文本' }),
    );

    // info 阶段 2：overlay 释放（disposeOverlay 调用后 overlay 变空）
    const overlayDisposed: Record<string, YuanMessagePart[]> = {};
    const mergedAfterDispose = mergePartsWithOverlay(uiMessages, overlayDisposed);

    // info 验证：回退到 DB parts
    expect(mergedAfterDispose['msg-1']).toBe(dbParts);
    expect(mergedAfterDispose['msg-1'][0]).toEqual(
      expect.objectContaining({ id: 'db-1', text: 'DB 持久化文本' }),
    );
  });

  // info 用例 3：overlay 为空时，渲染使用 DB parts
  test('overlay 为空时应使用 DB parts', () => {
    const dbParts = [
      makeTextPart('db-1', 'DB 文本'),
      makeReasoningPart('db-2', 'DB 推理'),
    ];
    const uiMessages = [makeDbMessage('msg-1', dbParts)];

    const overlay: Record<string, YuanMessagePart[]> = {};

    const merged = mergePartsWithOverlay(uiMessages, overlay);

    // info 验证：使用 DB parts
    expect(merged['msg-1']).toBe(dbParts);
    expect(merged['msg-1']).toHaveLength(2);
  });

  // info 用例 4：流式进行中（overlay 活跃），渲染使用 overlay parts
  test('流式进行中应实时使用 overlay parts', () => {
    const dbParts = [makeTextPart('db-1', '旧文本')];
    const uiMessages = [makeDbMessage('msg-1', dbParts)];

    // info 流式 chunk 1
    const overlayChunk1: Record<string, YuanMessagePart[]> = {
      'msg-1': [makeTextPart('stream-1', '流式片段1')],
    };
    const merged1 = mergePartsWithOverlay(uiMessages, overlayChunk1);
    expect(merged1['msg-1'][0]).toEqual(
      expect.objectContaining({ id: 'stream-1', text: '流式片段1' }),
    );

    // info 流式 chunk 2（overlay 更新）
    const overlayChunk2: Record<string, YuanMessagePart[]> = {
      'msg-1': [
        makeTextPart('stream-1', '流式片段1'),
        makeTextPart('stream-2', '流式片段2'),
      ],
    };
    const merged2 = mergePartsWithOverlay(uiMessages, overlayChunk2);
    expect(merged2['msg-1']).toHaveLength(2);
    expect(merged2['msg-1'][1]).toEqual(
      expect.objectContaining({ id: 'stream-2', text: '流式片段2' }),
    );
  });

  // info 用例 5：多条消息混合 — 部分有 overlay，部分无
  test('多条消息部分有 overlay 时应分别处理', () => {
    const msg1Parts = [makeTextPart('db-1', '消息1 DB')];
    const msg2Parts = [makeTextPart('db-2', '消息2 DB')];
    const uiMessages = [
      makeDbMessage('msg-1', msg1Parts),
      makeDbMessage('msg-2', msg2Parts),
    ];

    // info 只有 msg-1 有 overlay
    const overlay: Record<string, YuanMessagePart[]> = {
      'msg-1': [makeTextPart('overlay-1', '消息1 overlay')],
    };

    const merged = mergePartsWithOverlay(uiMessages, overlay);

    // info msg-1 使用 overlay
    expect(merged['msg-1'][0]).toEqual(
      expect.objectContaining({ id: 'overlay-1' }),
    );
    // info msg-2 使用 DB
    expect(merged['msg-2']).toBe(msg2Parts);
  });

  // info 用例 6：overlay 为空数组时不覆盖（length === 0）
  test('overlay 为空数组时不应覆盖 DB parts', () => {
    const dbParts = [makeTextPart('db-1', 'DB 文本')];
    const uiMessages = [makeDbMessage('msg-1', dbParts)];

    // info overlay 存在但为空数组
    const overlay: Record<string, YuanMessagePart[]> = {
      'msg-1': [],
    };

    const merged = mergePartsWithOverlay(uiMessages, overlay);

    // info 验证：空数组不覆盖，仍使用 DB
    expect(merged['msg-1']).toBe(dbParts);
  });

  // info 用例 7：完整交接流程 — overlay 活跃 → 完成 → 释放 → DB 更新
  test('完整交接流程：overlay 活跃 → 释放 → DB 成为唯一真相源', () => {
    const initialDbParts = [makeTextPart('db-init', '初始')];
    const uiMessages = [makeDbMessage('msg-1', initialDbParts)];

    // info 步骤 1：流式开始，overlay 活跃
    const streamingOverlay: Record<string, YuanMessagePart[]> = {
      'msg-1': [makeTextPart('stream', '流式内容')],
    };
    const duringStream = mergePartsWithOverlay(uiMessages, streamingOverlay);
    expect(duringStream['msg-1'][0]).toEqual(
      expect.objectContaining({ id: 'stream', text: '流式内容' }),
    );

    // info 步骤 2：流结束，DB 更新为最终内容
    const finalDbParts = [
      makeReasoningPart('final-reason', '最终推理'),
      makeTextPart('final-text', '最终文本'),
    ];
    const updatedMessages = [makeDbMessage('msg-1', finalDbParts)];

    // info 步骤 3：overlay 释放
    const emptyOverlay: Record<string, YuanMessagePart[]> = {};
    const afterHandoff = mergePartsWithOverlay(updatedMessages, emptyOverlay);

    // info 验证：DB 成为唯一真相源，包含最终持久化的 parts
    expect(afterHandoff['msg-1']).toBe(finalDbParts);
    expect(afterHandoff['msg-1']).toHaveLength(2);
    expect(afterHandoff['msg-1'][0]).toEqual(
      expect.objectContaining({ type: 'reasoning', text: '最终推理' }),
    );
    expect(afterHandoff['msg-1'][1]).toEqual(
      expect.objectContaining({ type: 'text', text: '最终文本' }),
    );
  });
});
