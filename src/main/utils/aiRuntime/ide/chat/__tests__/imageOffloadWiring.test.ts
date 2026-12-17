/**
 * @jest-environment node
 */
/**
 * 图片预算拒绝恢复接线契约测试
 *
 * 顶层服务无法在 jest 直接加载，按既有范式断言源码契约：
 * - 请求错误事件透传 code 与 offloadImages；
 * - 占位重试位于媒体限制死路判断之前，并消费占位后的新历史。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** 读取源码 */
function readSource(...segments: string[]): string {
  return readFileSync(join(__dirname, ...segments), 'utf8');
}

/** ideChatService 源码（请求错误事件与图片占位恢复接线） */
const chatServiceSource = readSource('..', 'ideChatService.ts');

describe('图片预算拒绝恢复接线', () => {
  it('请求错误事件透传 code 与 offloadImages 字段', () => {
    expect(chatServiceSource).toContain('extractRequestErrorFailureFields(err)');
    expect(chatServiceSource).toMatch(
      /requestErrorFailure\.code !== undefined\s*\n\s*\? \{ code: requestErrorFailure\.code \}/,
    );
    expect(chatServiceSource).toMatch(
      /requestErrorFailure\.offloadImages !== undefined\s*\n\s*\? \{ offloadImages: requestErrorFailure\.offloadImages \}/,
    );
  });

  it('占位重试使用新历史且不占自动重试预算', () => {
    expect(chatServiceSource).toContain('offloadOldestHistoryImages(history, requestErrorFailure.offloadImages)');
    expect(chatServiceSource).toMatch(
      /return runIdeChatTurn\(\{\s*\n\s*\.\.\.options,\s*\n\s*history: offloaded\.history,/,
    );
  });

  it('占位重试位于媒体限制死路判断之前', () => {
    const offloadIndex = chatServiceSource.indexOf('offloadOldestHistoryImages(history, requestErrorFailure.offloadImages)');
    const mediaDeadEndIndex = chatServiceSource.indexOf('isMediaLimitPayloadRejection(err)');
    expect(offloadIndex).toBeGreaterThan(-1);
    expect(mediaDeadEndIndex).toBeGreaterThan(-1);
    expect(offloadIndex).toBeLessThan(mediaDeadEndIndex);
  });
});
