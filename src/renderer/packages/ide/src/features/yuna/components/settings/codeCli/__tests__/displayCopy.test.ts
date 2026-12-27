/** coding agent 用户可见文案不暴露旧产品展示名。 */
import fs from 'node:fs';
import path from 'node:path';
import { CodeCli } from '../../../../../../../../agent-chat/src/vendor/shared/types/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../../../agent-chat/src/vendor/shared/data/presets/codeCliTools';
import { AGENT_RUNTIME_CAPABILITIES } from '../../../../../../../../../../shared/ai/agentRuntimeCapabilities';
import { CLI_TOOLS } from '../../../../../../../../agent-chat/src/components/settings/codeCli/cliTools';
import { messagesZhCN } from '../../../../../../../../agent-chat/src/i18n/messages.zh-CN';
import { messagesEn } from '../../../../../../../../agent-chat/src/i18n/messages.en';

describe('coding agent 展示文案', () => {
  it('工具选择、预设与运行时能力统一显示 coding agent', () => {
    const option = CLI_TOOLS.find((item) => item.value === CodeCli.DEEPSEEK_HARNESS);
    const preset = CODE_CLI_TOOL_PRESET_MAP[CodeCli.DEEPSEEK_HARNESS];
    expect(option?.label).toBe('coding agent');
    expect(preset?.name).toBe('coding agent');
    expect(preset?.description).toContain('coding agent');
    expect(AGENT_RUNTIME_CAPABILITIES.dsh.label).toBe('coding agent');
  });

  it('中英文状态提示不再包含旧展示名', () => {
    expect(messagesZhCN['settings.codeCli.panel.dshStopped']).toBe('coding agent 已停止');
    expect(messagesZhCN['settings.codeCli.panel.dshNotRunning']).toBe('coding agent 未运行，请先启动');
    expect(messagesEn['settings.codeCli.panel.dshStopped']).toBe('coding agent stopped');
    expect(messagesEn['settings.codeCli.panel.dshNotRunning']).toBe('coding agent is not running; start it first');
  });
});

  it('IDE 页面标题、启动页与中英文主展示名统一为 coding agent', () => {
    const ideHtml = fs.readFileSync(path.join(__dirname, '../../../../../../../ide.html'), 'utf8');
    expect(ideHtml).toContain('<title>coding agent</title>');
    expect(ideHtml).toContain('class="boot-splash-title">coding agent</span>');
    expect(ideHtml).not.toContain('Yuna IDE');
    expect(messagesZhCN['app.help.about']).toBe('关于 coding agent');
    expect(messagesZhCN['settings.autoUpdate.lead']).toContain('Yuna');
    expect(messagesEn['settings.autoUpdate.lead']).toContain('Yuna');
    expect(messagesZhCN['settings.autoUpdate.lead']).not.toContain('coding agent');
    expect(messagesEn['settings.autoUpdate.lead']).not.toContain('coding agent');
  });
