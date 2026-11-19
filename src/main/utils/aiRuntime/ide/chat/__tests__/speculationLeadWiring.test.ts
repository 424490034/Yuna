/**
 * @jest-environment node
 */
/**
 * 投机 lead 接线契约测试
 *
 * 顶层服务无法在 jest 直接加载，按既有范式断言源码契约：
 * - 触发判定统一走方法顺序感知的入口；
 * - 原生压缩不可用时按后续方法继续判定；
 * - 本地方法优先时不产生投机请求。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** ideChatService 源码（投机门槛接线） */
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');

describe('投机 lead 接线', () => {
  it('触发判定入口由方法顺序派生', () => {
    expect(chatServiceSource).toMatch(/shouldArmSpeculation\(\{/);
    expect(chatServiceSource).toMatch(
      /const speculativeMethods = resolveIdeCompactionMethodOrder\(/,
    );
    expect(chatServiceSource).not.toMatch(/isSpeculationArmed\(/);
  });

  it('原生压缩可用性参与方法过滤', () => {
    expect(chatServiceSource).toMatch(/const speculativeRemoteAvailable =/);
    expect(chatServiceSource).toMatch(/remoteAvailable: speculativeRemoteAvailable,/);
  });

  it('投机方法取自设置域压缩方法顺序', () => {
    expect(chatServiceSource).toMatch(
      /readAgentSettingsSnapshot\(\)\.compactionMethodOrder,/,
    );
  });
});
