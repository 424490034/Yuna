// info AnyAgentTool readOnly 标志单测：类型存在且可选（refactor-edge-agent-shared-base Task 1）
import type { AnyAgentTool } from '../_shared/toolTypes';

// info readOnly 标志类型存在且可选（编译期断言 + 运行时透传）
describe('AnyAgentTool readOnly 标志', () => {
  it('允许标注 readOnly 且不影响既有结构', () => {
    const tool: AnyAgentTool = {
      name: 't',
      description: 'd',
      parameters: {},
      execute: async () => ({}),
      readOnly: true,
    };
    expect(tool.readOnly).toBe(true);
  });

  it('不标注 readOnly 时字段为 undefined（可选语义）', () => {
    const tool: AnyAgentTool = {
      name: 't2',
      description: 'd',
      parameters: {},
      execute: async () => ({}),
    };
    expect(tool.readOnly).toBeUndefined();
  });
});
