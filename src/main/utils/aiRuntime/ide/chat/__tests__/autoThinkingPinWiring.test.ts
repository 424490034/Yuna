/**
 * @jest-environment node
 */
// info auto-thinking 线程固定档位接线测试：ideChatService/chatRpc 无法在 jest 直接加载，走源码契约断言。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** 读取主进程源文件 */
const readSource = (...segments: string[]): string =>
  readFileSync(join(__dirname, ...segments), 'utf8');

const chatServiceSource = readSource('..', 'ideChatService.ts');
const chatRpcSource = readSource(
  '..',
  '..',
  '..',
  '..',
  'nodeServer',
  'server',
  'ideAsync',
  'chatRpc.ts',
);

describe('auto-thinking 线程固定档位接线', () => {
  it('ideChatService 读取固定档位，命中时跳过分类并复用', () => {
    expect(chatServiceSource).toContain('normalizeAutoThinkingPin(options.autoThinkingPin)');
    expect(chatServiceSource).toContain('shouldReuseAutoThinkingPin({');
    expect(chatServiceSource).toContain('pinnedAutoThinkingLevel === undefined');
    expect(chatServiceSource).toContain('auto-thinking 复用线程固定档位');
    expect(chatServiceSource).toContain('options.onAutoThinkingPinChange?.(null)');
  });

  it('ideChatService 分类成功后写入线程固定档位（含路由键）', () => {
    expect(chatServiceSource).toContain('options.onAutoThinkingPinChange?.({');
    expect(chatServiceSource).toContain('level: resolvedAutoLevel');
    expect(chatServiceSource).toContain('routeKey: autoThinkingRouteKey');
  });

  it('chatRpc 透传并持久化线程固定档位，显式档位时清除', () => {
    expect(chatRpcSource).toContain('...(threadRecord?.autoThinkingPin');
    expect(chatRpcSource).toContain('autoThinkingPin: threadRecord.autoThinkingPin');
    expect(chatRpcSource).toContain('targetThread.autoThinkingPin = { level: pin.level, routeKey: pin.routeKey }');
    expect(chatRpcSource).toContain('delete targetThread.autoThinkingPin');
    expect(chatRpcSource).toContain('...(source.autoThinkingPin ? { autoThinkingPin: source.autoThinkingPin } : {})');
  });
});
