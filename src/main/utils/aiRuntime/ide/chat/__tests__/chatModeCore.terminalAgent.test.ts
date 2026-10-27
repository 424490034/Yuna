// info 终端 resident 的 agent 模式工具门测试：不得进入只读剥离分支
import { isModeWithoutMcpTools, parseIdeComposerMode } from '../chatModeCore';

describe('chatModeCore 终端 agent 模式', () => {
  it('agent 模式不剥离工具（终端 resident 工具能力保留）', () => {
    const mode = parseIdeComposerMode('agent');
    expect(mode).toBe('agent');
    // info 只有 plan/ask/debug 会剥离写工具/MCP；agent 不受影响
    expect(isModeWithoutMcpTools(mode)).toBe(false);
  });
});
