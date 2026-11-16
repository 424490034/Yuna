/**
 * @jest-environment node
 */
// info U1 辅助服务策略接线测试：ideChatService 顶层依赖无法在 jest 直接加载，
// info 接线断言走源码契约（既有范式）；归一/关闭/仅当前 provider 语义由共享核心单测覆盖
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** ideChatService 源码（接线契约断言数据源） */
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');

/** 截取源码中 start 与 end 锚点之间的片段（缺失时抛错便于定位） */
function sliceBetween(start: string, end: string): string {
  const startIdx = chatServiceSource.indexOf(start);
  expect(startIdx).toBeGreaterThanOrEqual(0);
  const endIdx = chatServiceSource.indexOf(end, startIdx);
  expect(endIdx).toBeGreaterThan(startIdx);
  return chatServiceSource.slice(startIdx, endIdx);
}

describe('U1 辅助服务策略接线', () => {
  it('策略读取走 agent 域快照与共享归一', () => {
    const block = sliceBetween(
      'export function readIdeAuxiliaryModelPolicy()',
      '/** 角色所属辅助类别',
    );
    expect(block).toContain('readIdeAuxiliaryModelPolicyFromSettings');
  });

  it('辅助模型解析在关闭时返回 null，仅当前 provider 时校验目标 provider', () => {
    const block = sliceBetween(
      'export function resolveIdeAuxiliaryModelConfig(',
      '/** 辅助角色模型解析结果',
    );
    expect(block).toContain("mode === 'off'");
    expect(block).toContain('isIdeAuxiliaryTargetProviderAllowed');
    expect(block).toContain('providerKey');
  });

  it('辅助模型选择解析同样受策略约束', () => {
    const block = sliceBetween(
      'export function resolveIdeAuxiliaryModelSelection(',
      '/** 线程级审查状态',
    );
    expect(block).toContain("mode === 'off'");
    expect(block).toContain('isIdeAuxiliaryTargetProviderAllowed');
  });

  it('旁路审阅解析受 judge 策略约束', () => {
    const block = sliceBetween(
      'export function resolveAdvisorModelConfig(',
      '将身份预设请求头并入解析配置',
    );
    expect(block).toContain('readIdeAuxiliaryModelPolicy().judge');
    expect(block).toContain("mode === 'off'");
  });

  it('auto-thinking 关闭时不发判定请求，仅当前 provider 时过滤跨 provider 判官', () => {
    const block = sliceBetween(
      'async function classifyAutoThinkingLevelViaLlm(',
      'info 分类耗时起点',
    );
    expect(block).toContain("judgePolicyMode === 'off'");
    expect(block).toContain('resolveAutoThinkingFallback');
    expect(block).toContain('isIdeAuxiliaryProviderAllowed');
    expect(block).toContain('config.providerKey');
  });

  it('find 判官受 judge 策略约束', () => {
    const block = sliceBetween(
      'const findJudgeModelId = readFindJudgeModelId(threadModelId);',
      'if (shouldEnableFindTool(',
    );
    expect(block).toContain("findJudgePolicyMode !== 'off'");
    expect(block).toContain('isIdeAuxiliaryTargetProviderAllowed');
  });

  it('主轮角色切换不受辅助策略影响（plan/implement 解析链保持不变）', () => {
    expect(chatServiceSource).toContain("readIdeRoleModelsSnapshot() }, 'plan')");
    expect(chatServiceSource).toContain("readIdeRoleModelsSnapshot() }, 'implement')");
  });
});
