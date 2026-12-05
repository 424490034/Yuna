/** 结构化工具块的渲染细节旁路回收测试。 */

import {
  parseAgentAssistantPayload,
  createStructuredTurnBuilder,
  type AgentAssistantToolPart,
} from '../structuredAssistantCore';
import {
  registerToolRenderDetails,
  takeToolRenderDetails,
} from '../../../../../../shared/ide/toolRenderDetailsChannel';

/** 取载荷中的首个工具块 */
function firstToolPart(raw: string): AgentAssistantToolPart {
  const payload = parseAgentAssistantPayload(raw);
  const part = payload?.parts.find((item) => item.type === 'tool');
  return part as AgentAssistantToolPart;
}

describe('结构化工具块 renderDetails', () => {
  it('fillResult 按 toolCallId 回收旁路细节，模型文本保持干净', () => {
    registerToolRenderDetails('tc-structured-1', {
      checkoutNotice: 'Edited worktree: feature (session: main)',
    });
    const builder = createStructuredTurnBuilder();
    builder.pushTool('tc-structured-1', 'edit', { path: 'src/a.ts' });
    builder.fillResult('tc-structured-1', 'Updated src/a.ts', true);
    const part = firstToolPart(builder.serialize());
    expect(part.result).toBe('Updated src/a.ts');
    expect(part.result).not.toContain('yuna-tool-details');
    expect(part.renderDetails).toEqual({
      checkoutNotice: 'Edited worktree: feature (session: main)',
    });
    expect(takeToolRenderDetails('tc-structured-1')).toBeUndefined();
  });

  it('无旁路登记时零变化（不新增 renderDetails）', () => {
    const builder = createStructuredTurnBuilder();
    builder.pushTool('tc-structured-none', 'bash', { command: 'ls' });
    builder.fillResult('tc-structured-none', 'ok', true);
    const part = firstToolPart(builder.serialize());
    expect(part.result).toBe('ok');
    expect(part.renderDetails).toBeUndefined();
  });

  it('历史载荷带旧尾注时仍按原文保留（渲染层负责解码展示）', () => {
    const builder = createStructuredTurnBuilder();
    builder.pushTool('tc-structured-legacy', 'edit', { path: 'src/a.ts' });
    builder.fillResult(
      'tc-structured-legacy',
      'Updated src/a.ts\n<!--yuna-tool-details:eyJjaGVja291dE5vdGljZSI6ImxlZ2FjeSJ9-->',
      true,
    );
    const part = firstToolPart(builder.serialize());
    expect(part.result).toContain('yuna-tool-details');
    expect(part.renderDetails).toBeUndefined();
  });
});
