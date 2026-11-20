/**
 * @jest-environment node
 */
// info 标题副调用用量归因接线契约：ideChatService 顶层依赖较重，
// info 接线断言走源码契约；归因与去重语义由 titleUsageCore 单测覆盖
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// info 会话服务源码（标题生成与用量入账接线数据源）
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');

// info 会话 RPC 源码（标题调用方透传线程 id 数据源）
const chatRpcSource = readFileSync(
  join(__dirname, '..', '..', '..', '..', 'nodeServer', 'server', 'ideAsync', 'chatRpc.ts'),
  'utf8',
);

/** 取源码中 anchor 从 from 起首次出现的下标（缺失时报 -1 便于定位） */
function indexOfOrThrow(source: string, anchor: string, from = 0): number {
  const index = source.indexOf(anchor, from);
  expect(index).toBeGreaterThanOrEqual(0);
  return index;
}

describe('标题副调用用量归因接线', () => {
  it('标题生成后按 purpose=title 入账且带入线程 id', () => {
    const start = indexOfOrThrow(chatServiceSource, 'export async function generateIdeThreadTitle(');
    const end = indexOfOrThrow(chatServiceSource, '/** 轮次上下文块总大小上限', start);
    const block = chatServiceSource.slice(start, end);
    expect(block).toContain('recordTitleUsageOnce(');
    expect(block).toContain('recordUsageEvent,');
    expect(block).toContain('threadId');
    expect(block).toContain('extractStepUsage({ usage: res.usage })');
  });

  it('初始命名与漂移刷新调用方都透传 threadId', () => {
    const upgradeStart = indexOfOrThrow(
      chatRpcSource,
      'const generated = await generateIdeThreadTitle({',
    );
    const upgradeEnd = indexOfOrThrow(chatRpcSource, 'if (!generated)', upgradeStart);
    expect(chatRpcSource.slice(upgradeStart, upgradeEnd)).toContain('threadId,');

    const driftStart = indexOfOrThrow(
      chatRpcSource,
      'const generated = await generateIdeThreadTitle({',
      upgradeEnd,
    );
    const driftEnd = indexOfOrThrow(chatRpcSource, 'if (!generated)', driftStart);
    expect(chatRpcSource.slice(driftStart, driftEnd)).toContain('threadId: params.threadId,');
  });
});
