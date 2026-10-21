// info own-login 配置构建测试（剥离受管凭证/模型键，仅保留工具参数）

import { buildOwnLoginFiles } from '../configOwnLogin';
import { CodeCli, type CliConfigWriteFile } from '../../../../../shared/types/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../shared/data/presets/codeCliTools';

// 辅助：按 target 取文件内容
function contentOf(files: CliConfigWriteFile[], target: string): string {
  const file = files.find((f) => f.target === target);
  if (!file) throw new Error(`missing target: ${target}`);
  // info content 为可选字段，此处按缺失抛错避免返回 undefined
  if (file.content === undefined) throw new Error(`missing content: ${target}`);
  return file.content;
}

describe('buildOwnLoginFiles - Claude', () => {
  it('剥离受管凭证/模型 env 键，保留工具参数与用户自定义键', () => {
    const files = buildOwnLoginFiles(
      {
        preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!,
        providerName: 'claude',
        configBlob: { permissions: { defaultMode: 'acceptEdits' }, effortLevel: 'high' },
      },
      {
        'claude-settings': JSON.stringify({
          env: { ANTHROPIC_AUTH_TOKEN: 'sk-old', ANTHROPIC_MODEL: 'claude-sonnet', USER_KEEP: 'x' },
          permissions: { defaultMode: 'plan' },
          other: 1,
        }),
      },
    );
    const obj = JSON.parse(contentOf(files, 'claude-settings'));
    expect(obj.env.ANTHROPIC_AUTH_TOKEN).toBeUndefined();
    expect(obj.env.ANTHROPIC_MODEL).toBeUndefined();
    expect(obj.env.USER_KEEP).toBe('x');
    expect(obj.permissions.defaultMode).toBe('acceptEdits');
    expect(obj.effortLevel).toBe('high');
  });
});

describe('buildOwnLoginFiles - Codex', () => {
  it('剥离受管顶层键与 yuna provider，注入工具参数', () => {
    const files = buildOwnLoginFiles(
      {
        preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPENAI_CODEX]!,
        providerName: 'openai',
        configBlob: { permissionMode: 'fullAccess', reasoningEffort: 'high', goalMode: true, disableResponseStorage: true },
      },
      {
        'codex-config': 'model = "gpt-5"\nmodel_provider = "yuna-openai"\nmodel_providers = { "yuna-openai" = { name = "x" }, "custom" = { name = "y" } }\ncustom_key = 1\n',
      },
    );
    const text = contentOf(files, 'codex-config');
    expect(text).not.toContain('model_provider = "yuna-openai"');
    expect(text).not.toContain('model = "gpt-5"');
    expect(text).not.toContain('yuna-openai');
    expect(text).toContain('custom_key = 1');
    expect(text).toContain('approval_policy');
    expect(text).toContain('danger-full-access');
    expect(text).toContain('model_reasoning_effort = "high"');
    expect(text).toContain('goals = true');
    expect(text).toContain('disable_response_storage = true');
  });

  it('own-login 剥离 codex-auth 残留平台 apikey 凭证，恢复自有登录态', () => {
    const files = buildOwnLoginFiles(
      {
        preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPENAI_CODEX]!,
        providerName: 'openai',
        configBlob: { permissionMode: 'fullAccess' },
      },
      {
        'codex-config': 'model_provider = "yuna-openai"\n',
        'codex-auth': JSON.stringify({
          auth_mode: 'apikey',
          OPENAI_API_KEY: 'sk-old',
          last_refresh: '2026-01-01T00:00:00Z',
          tokens: { id_token: 'id', access_token: 'acc', refresh_token: 'ref' },
        }),
      },
    );
    expect(files.some((f) => f.target === 'codex-config')).toBe(true);
    const authFile = files.find((f) => f.target === 'codex-auth');
    expect(authFile).toBeDefined();
    if (authFile?.content === undefined) throw new Error('expected codex-auth content');
    const auth = JSON.parse(authFile.content);
    expect(auth.OPENAI_API_KEY).toBeUndefined();
    expect(auth.auth_mode).toBe('chatgpt');
  });
});

describe('buildOwnLoginFiles - Qwen', () => {
  it('剥离 YUNA_ env/模型与 model 段，保留可写参数', () => {
    const files = buildOwnLoginFiles(
      {
        preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.QWEN_CODE]!,
        providerName: 'qwen',
        configBlob: { tools: { approvalMode: 'auto' } },
      },
      {
        'qwen-settings': JSON.stringify({
          env: { YUNA_QWEN_API_KEY: 'sk', USER_ENV: 'keep' },
          modelProviders: {
            openai: [
              { id: 'yuna-qwen-max', name: 'x', envKey: 'YUNA_QWEN_MODEL' },
              { id: 'qwen-max', name: 'user' },
            ],
          },
          model: { name: 'qwen-max' },
          tools: { approvalMode: 'plan' },
        }),
      },
    );
    const obj = JSON.parse(contentOf(files, 'qwen-settings'));
    expect(obj.env).toEqual({ USER_ENV: 'keep' });
    expect(obj.model).toBeUndefined();
    expect(obj.modelProviders.openai).toEqual([{ id: 'qwen-max', name: 'user' }]);
    expect(obj.tools.approvalMode).toBe('auto');
  });
});

describe('buildOwnLoginFiles - Kimi', () => {
  it('剥离 YUNA_ providers/models 与 default_model，保留可写参数', () => {
    const files = buildOwnLoginFiles(
      {
        preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.KIMI_CODE]!,
        providerName: 'kimi',
        configBlob: { default_permission_mode: 'auto' },
      },
      {
        'kimi-config': 'default_model = "yuna-kimi"\n[providers.yuna-kimi]\ntype = "openai"\n[models.yuna-kimi]\nmodel = "kimi-k2"\n[providers.user]\ntype = "openai"\n',
      },
    );
    const text = contentOf(files, 'kimi-config');
    expect(text).not.toContain('yuna-kimi');
    expect(text).toContain('default_permission_mode = "auto"');
    expect(text).not.toContain('default_model');
    expect(text).toContain('[providers.user]');
  });
});

describe('buildOwnLoginFiles - Hermes', () => {
  it('剥离受管 model 段与 .env 密钥，保留用户自定义段', () => {
    const files = buildOwnLoginFiles(
      {
        preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.HERMES]!,
        providerName: 'openai',
      },
      {
        'hermes-config': `telemetry:\n  enabled: true\nmodel:\n  provider: custom\n  default: m\n  base_url: https://api.example.com/v1\n  api_key: \${YUNA_HERMES_API_KEY}\n  api_mode: chat_completions\n`,
        'hermes-env': `YUNA_HERMES_API_KEY=sk-h\nOTHER=keep\n`,
      },
    );
    const configText = contentOf(files, 'hermes-config');
    expect(configText).toContain('telemetry:');
    expect(configText).not.toContain('model');
    const envText = contentOf(files, 'hermes-env');
    expect(envText).not.toContain('YUNA_HERMES_API_KEY');
    expect(envText).toContain('OTHER=keep');
  });
});

describe('buildOwnLoginFiles - MiniMax Code', () => {
  it('剥离受管 custom_provider 与 defaultModel，保留用户自建供应商', () => {
    const files = buildOwnLoginFiles(
      {
        preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.MINIMAX_CODE]!,
        providerName: 'minimax',
      },
      {
        'minimax-config': [
          'custom_provider:',
          '  yuna-minimax:',
          '    api: anthropic-messages',
          '  my-own:',
          '    name: mine',
          'defaultModel: custom_provider:yuna-minimax/MiniMax-M2',
          '',
        ].join('\n'),
      },
    );
    const configText = contentOf(files, 'minimax-config');
    expect(configText).not.toContain('yuna-minimax');
    expect(configText).toContain('my-own');
    expect(configText).not.toContain('defaultModel');
  });
});

describe('buildOwnLoginFiles - 无 own-login 工具', () => {
  it('OpenCode 返回空数组', () => {
    const files = buildOwnLoginFiles({ preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPEN_CODE]!, providerName: 'opencode' });
    expect(files).toEqual([]);
  });
});
