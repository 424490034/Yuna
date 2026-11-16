/**
 * @jest-environment node
 */
/**
 * 压缩模型选择接线契约测试
 *
 * 顶层服务无法在 jest 直接加载，按既有范式断言源码契约：
 * - 选择入口统一走当前模型优先 + 专用覆盖；
 * - 专用配置不可用时回退当前模型并记录原因；
 * - 原生失败回退时输出完整记录（模型 / 协议 / 失败证据）。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** ideChatService 源码（压缩目标选择与回退记录接线） */
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');

describe('压缩模型选择接线', () => {
  it('统一经选择入口解析目标（当前模型优先）', () => {
    expect(chatServiceSource).toMatch(
      /const selection = selectNativeCompactionTarget\(\{/,
    );
    expect(chatServiceSource).toMatch(/const compactionTarget: EffectiveCompactionTarget = selection\.target;/);
    expect(chatServiceSource).toMatch(/nativeCompactionEnabled: true,/);
  });

  it('专用配置生效与回退当前模型各有可观测记录', () => {
    expect(chatServiceSource).toMatch(/selection\.reason === 'override'/);
    expect(chatServiceSource).toMatch(/selection\.reason === 'override-unsupported-fallback-current'/);
    expect(chatServiceSource).toMatch(/selection\.overrideFailure/);
  });

  it('能力不可用属预期路径：记录选择原因后回退本地摘要', () => {
    expect(chatServiceSource).toMatch(
      /`\[ide-agent\] 原生压缩不可用: reason=\$\{support\.reason \?\? 'capability-unsupported'\}, selection=\$\{selection\.reason\}/,
    );
  });

  it('原生失败回退输出完整记录（模型 / 协议 / 失败证据）', () => {
    expect(chatServiceSource).toMatch(/buildCompactionFallbackRecord\(\{/);
    expect(chatServiceSource).toMatch(/压缩回退完整记录: \$\{JSON\.stringify\(fallback\)\}/);
    expect(chatServiceSource).toMatch(/\.\.\.\(fallback \? \{ fallback \} : \{\}\)/);
  });
});
