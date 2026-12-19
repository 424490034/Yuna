/**
 * @jest-environment node
 */
/**
 * 上下文 / 缓存逐轮指标接线契约测试
 *
 * 顶层服务无法在 jest 直接加载，按既有范式断言源码契约：
 * - 轮末用量事件携带上下文占用、压缩动作与压缩前后；
 * - chat span 与运行时事件同口径携带缓存/上下文指标；
 * - /context 追加逐轮指标回读段。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** ideChatService 源码（轮末指标落账） */
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');
/** chatRpc 源码（/context 回读接线） */
const chatRpcSource = readFileSync(
  join(__dirname, '..', '..', '..', '..', 'nodeServer', 'server', 'ideAsync', 'chatRpc.ts'),
  'utf8',
);

describe('逐轮上下文指标接线', () => {
  it('轮末指标由统一构造入口产出', () => {
    expect(chatServiceSource).toMatch(/const turnContextMetrics = buildTurnContextMetrics\(\{/);
    expect(chatServiceSource).toMatch(/contextUsedTokens: meterUsedTokens,/);
    expect(chatServiceSource).toMatch(/compactLevel !== 'none' \? \{ preCompactTokens \} : \{\}/);
  });

  it('用量事件携带上下文占用、窗口、压缩动作与压缩前后', () => {
    expect(chatServiceSource).toMatch(/contextTokens: turnContextMetrics\.contextUsedTokens,/);
    expect(chatServiceSource).toMatch(/contextWindow: turnContextMetrics\.contextWindowTokens,/);
    expect(chatServiceSource).toMatch(/compactLevel: turnContextMetrics\.compactionLevel,/);
    expect(chatServiceSource).toMatch(
      /postCompactTokens: turnContextMetrics\.postCompactTokens/,
    );
  });

  it('chat span 与运行时事件同源携带指标', () => {
    expect(chatServiceSource).toMatch(/cacheReadTokens: turnContextMetrics\.cacheReadTokens,/);
    expect(chatServiceSource).toMatch(/cacheWriteTokens: turnContextMetrics\.cacheWriteTokens,/);
    // info span 与 chat.turn.end 各出现一次上下文占用字段
    const contextFieldCount =
      chatServiceSource.split('contextTokens: turnContextMetrics.contextUsedTokens,').length - 1;
    expect(contextFieldCount).toBeGreaterThanOrEqual(3);
  });

  it('/context 追加逐轮指标回读段', () => {
    expect(chatRpcSource).toMatch(/formatTurnContextMetrics\(readThreadTurnContextMetrics\(/);
  });
});
