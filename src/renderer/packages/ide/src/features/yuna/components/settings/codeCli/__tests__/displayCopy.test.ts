/** DSH 用户可见文案不暴露旧产品展示名。 */
import { CodeCli } from '../../../../../../../../../../shared/types/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../../../../../shared/data/presets/codeCliTools';
import { AGENT_RUNTIME_CAPABILITIES } from '../../../../../../../../../../shared/ai/agentRuntimeCapabilities';
import { CLI_TOOLS } from '../cliTools';
import { messagesZhCN } from '../../../../i18n/messages.zh-CN';
import { messagesEn } from '../../../../i18n/messages.en';

describe('DSH 展示文案', () => {
  it('工具选择、预设与运行时能力统一显示 DSH', () => {
    const option = CLI_TOOLS.find((item) => item.value === CodeCli.DEEPSEEK_HARNESS);
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.DEEPSEEK_HARNESS];
    expect(option?.label).toBe('DSH');
    expect(preset?.name).toBe('DSH');
    expect(preset?.description).toContain('DSH');
    expect(AGENT_RUNTIME_CAPABILITIES.dsh.label).toBe('DSH');
  });

  it('中英文状态提示不再包含 DeepSeek Harness', () => {
    expect(messagesZhCN['settings.codeCli.panel.dshStopped']).toBe('DSH 已停止');
    expect(messagesZhCN['settings.codeCli.panel.dshNotRunning']).toBe('DSH 未运行，请先启动');
    expect(messagesEn['settings.codeCli.panel.dshStopped']).toBe('DSH stopped');
    expect(messagesEn['settings.codeCli.panel.dshNotRunning']).toBe('DSH is not running; start it first');
  });
});