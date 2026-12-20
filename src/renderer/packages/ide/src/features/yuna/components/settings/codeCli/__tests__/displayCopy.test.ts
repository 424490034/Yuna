/** Yuna ide 用户可见文案不暴露旧产品展示名。 */
import { CodeCli } from '../../../../../../../../../../shared/types/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../../../../../shared/data/presets/codeCliTools';
import { AGENT_RUNTIME_CAPABILITIES } from '../../../../../../../../../../shared/ai/agentRuntimeCapabilities';
import { CLI_TOOLS } from '../cliTools';
import { messagesZhCN } from '../../../../i18n/messages.zh-CN';
import { messagesEn } from '../../../../i18n/messages.en';

describe('Yuna ide 展示文案', () => {
  it('工具选择、预设与运行时能力统一显示 Yuna ide', () => {
    const option = CLI_TOOLS.find((item) => item.value === CodeCli.DEEPSEEK_HARNESS);
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.DEEPSEEK_HARNESS];
    expect(option?.label).toBe('Yuna ide');
    expect(preset?.name).toBe('Yuna ide');
    expect(preset?.description).toContain('Yuna ide');
    expect(AGENT_RUNTIME_CAPABILITIES.dsh.label).toBe('Yuna ide');
  });

  it('中英文状态提示不再包含旧展示名', () => {
    expect(messagesZhCN['settings.codeCli.panel.dshStopped']).toBe('Yuna ide 已停止');
    expect(messagesZhCN['settings.codeCli.panel.dshNotRunning']).toBe('Yuna ide 未运行，请先启动');
    expect(messagesEn['settings.codeCli.panel.dshStopped']).toBe('Yuna ide stopped');
    expect(messagesEn['settings.codeCli.panel.dshNotRunning']).toBe('Yuna ide is not running; start it first');
  });
});