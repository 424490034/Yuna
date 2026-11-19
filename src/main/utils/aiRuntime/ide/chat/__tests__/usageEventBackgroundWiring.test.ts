/**
 * @jest-environment node
 */
// info 后台任务用量事件接线断言：常驻后台子代理成功/失败/无用量失败三条路径均带 background 标记
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** 被断言的服务源码 */
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');

describe('后台任务用量事件接线', () => {
  it('成功收口与失败补账带 background 标记', () => {
    const markers = chatServiceSource.match(/task\.keepAlive === true \? \{ background: true \}/g) ?? [];
    expect(markers.length).toBeGreaterThanOrEqual(2);
  });

  it('无步级用量的失败落账同样带 background 标记', () => {
    expect(chatServiceSource).toContain('background: task.keepAlive === true,');
  });
});
