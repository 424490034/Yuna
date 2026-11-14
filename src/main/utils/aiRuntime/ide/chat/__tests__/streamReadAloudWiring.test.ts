/**
 * 流式朗读接线契约（ideChatService 顶层依赖无法在 jest 直接加载，按源码契约断言）
 *
 * @jest-environment node
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** ideChatService 源码（轮次增量接线数据源） */
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');
/** 朗读 RPC 源码（停止/手动朗读抢占数据源） */
const voiceRpcSource = readFileSync(
  join(__dirname, '..', '..', '..', '..', 'nodeServer', 'server', 'ideAsync', 'voiceRpc.ts'),
  'utf8',
);
/** 聊天命令源码（/speak 抢占自动朗读数据源） */
const chatRpcSource = readFileSync(
  join(__dirname, '..', '..', '..', '..', 'nodeServer', 'server', 'ideAsync', 'chatRpc.ts'),
  'utf8',
);

describe('流式朗读接线', () => {
  it('助手回复轮次接入开始/增量/结束三段', () => {
    expect(chatServiceSource).toContain("from '../voice/streamingReadAloudBridge'");
    expect(chatServiceSource).toContain('beginStreamingReadAloud(threadId);');
    const feedCount = chatServiceSource.split('feedStreamingReadAloud(threadId,').length - 1;
    expect(feedCount).toBeGreaterThanOrEqual(7);
    expect(chatServiceSource).toContain(
      'finishStreamingReadAloud(threadId, controller.signal.aborted);',
    );
  });

  it('停止与手动朗读会取消自动朗读会话', () => {
    const cancelCount = voiceRpcSource.split('cancelStreamingReadAloud();').length - 1;
    expect(cancelCount).toBeGreaterThanOrEqual(2);
    expect(chatRpcSource).toContain('cancelStreamingReadAloud();');
  });
});
