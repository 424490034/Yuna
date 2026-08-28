// info 配置生成 builders 测试（9 工具 build/clear）

import { CodeCli } from '../../../../../shared/types/codeCli';
import type { CliConfigWriteFile } from '../../../../../shared/types/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../shared/data/presets/codeCliTools';
import { buildConfigFiles, clearConfigFiles, validateExistingConfigsParseable } from '../configBuilders';

// info 从写文件联合类型中取出必填 content
function contentOf(file: CliConfigWriteFile): string {
  return 'content' in file && file.content !== undefined ? file.content : '';
}

describe('buildConfigFiles', () => {
  it('claude 生成 claude-settings（env 三键 + permissions）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!,
      providerName: 'claude',
      resolved: { apiKey: 'sk-claude', baseUrl: 'https://api.example.com', model: 'claude-sonnet-4' },
      configBlob: { permissions: { defaultMode: 'default' } },
    });
    expect(files).toHaveLength(1);
    expect(files[0]?.target).toBe('claude-settings');
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.env.ANTHROPIC_BASE_URL).toBe('https://api.example.com');
    expect(obj.env.ANTHROPIC_AUTH_TOKEN).toBe('sk-claude');
    expect(obj.env.ANTHROPIC_MODEL).toBe('claude-sonnet-4');
    expect(obj.permissions.defaultMode).toBe('default');
  });

  // info MCP 注入修复：平台目录投影与用户 blob 合并（用户优先）
  it('claude 合并平台 MCP 投影与用户 mcpServers（用户优先）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!,
      providerName: 'claude',
      resolved: { apiKey: 'sk-claude', baseUrl: 'https://api.example.com', model: 'claude-sonnet-4' },
      configBlob: {
        mcpServers: { custom: { type: 'stdio', command: 'user-cmd' } },
      },
      platformMcp: {
        map: {
          'platform-fs': { type: 'stdio', command: 'npx', args: ['-y', 'fs-mcp'] },
          custom: { type: 'stdio', command: 'platform-cmd' },
        },
      },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.mcpServers).toEqual({
      'platform-fs': { type: 'stdio', command: 'npx', args: ['-y', 'fs-mcp'] },
      custom: { type: 'stdio', command: 'user-cmd' },
    });
  });

  // info 无 MCP 内容时保留磁盘已有 mcpServers（不删除）
  it('claude 无 MCP 内容时不产出 mcpServers 键', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!,
      providerName: 'claude',
      resolved: { apiKey: 'sk-claude', baseUrl: 'https://api.example.com', model: 'claude-sonnet-4' },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.mcpServers).toBeUndefined();
  });

  // info MCP 分方言注入：codex TOML mcp_servers 表（无 type 字段、http_headers）
  it('codex 合并平台 MCP 投影到 mcp_servers 表', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPENAI_CODEX]!,
      providerName: 'openai',
      resolved: { apiKey: 'sk', baseUrl: 'https://api.example.com/v1', model: 'gpt-5' },
      platformMcp: {
        map: {
          'remote-svc': { url: 'https://mcp.example.com/sse', http_headers: { Authorization: 'Bearer x' } },
          'local-svc': { command: 'npx', args: ['-y', 'svc'] },
        },
      },
    });
    const toml = contentOf(files.find((f) => f.target === 'codex-config') as CliConfigWriteFile);
    expect(toml).toContain('[mcp_servers.remote-svc]');
    expect(toml).toContain('http_headers');
    expect(toml).toContain('[mcp_servers.local-svc]');
  });

  // info MCP 分方言注入：opencode 顶层 mcp（local/remote 类型）
  it('opencode 合并平台 MCP 投影到顶层 mcp', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPEN_CODE]!,
      providerName: 'test',
      resolved: { apiKey: 'sk', baseUrl: 'https://api.example.com/v1', model: 'm-1' },
      platformMcp: {
        map: {
          'local-svc': { type: 'local', command: 'npx', args: [] },
          'remote-svc': { type: 'remote', url: 'https://mcp.example.com' },
        },
      },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.mcp).toEqual({
      'local-svc': { type: 'local', command: 'npx', args: [] },
      'remote-svc': { type: 'remote', url: 'https://mcp.example.com' },
    });
  });

  // info MCP 分方言注入：gemini settings.json mcpServers 数组（按 name 去重，已有优先）
  it('gemini 合并平台 MCP 数组到 settings.mcpServers（name 去重）', () => {
    const files = buildConfigFiles(
      {
        preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.GEMINI_CLI]!,
        providerName: 'google',
        resolved: { apiKey: 'sk', baseUrl: 'https://api.example.com', model: 'gemini-2.5-pro' },
        platformMcp: {
          list: [
            { name: 'platform-svc', url: 'https://mcp.example.com' },
            { name: 'dup', url: 'https://platform.example.com' },
          ],
        },
      },
      {
        'gemini-settings': JSON.stringify({
          mcpServers: [{ name: 'dup', url: 'https://existing.example.com' }],
        }),
      },
    );
    const settings = JSON.parse(
      contentOf(files.find((f) => f.target === 'gemini-settings') as CliConfigWriteFile),
    );
    expect(settings.mcpServers).toEqual([
      { name: 'dup', url: 'https://existing.example.com' },
      { name: 'platform-svc', url: 'https://mcp.example.com' },
    ]);
  });

  // info MCP 分方言注入：kimi TOML mcp_servers 表
  it('kimi 合并平台 MCP 投影到 mcp_servers 表', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.KIMI_CODE]!,
      providerName: 'moonshot',
      resolved: { apiKey: 'sk', baseUrl: 'https://api.example.com/v1', model: 'kimi-k2' },
      platformMcp: {
        map: { 'local-svc': { command: 'npx', args: [] } },
      },
    });
    const toml = contentOf(files[0] as CliConfigWriteFile);
    expect(toml).toContain('[mcp_servers.local-svc]');
  });

  // info MCP 分方言注入：pi settings.json mcpServers 映射
  it('pi 合并平台 MCP 投影到 settings.mcpServers', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.PI]!,
      providerName: 'test',
      resolved: { apiKey: 'sk', baseUrl: 'https://api.example.com', model: 'm-1' },
      platformMcp: {
        map: { 'local-svc': { type: 'stdio', command: 'npx', args: [] } },
      },
    });
    const settings = JSON.parse(
      contentOf(files.find((f) => f.target === 'pi-settings') as CliConfigWriteFile),
    );
    expect(settings.mcpServers).toEqual({
      'local-svc': { type: 'stdio', command: 'npx', args: [] },
    });
  });

  it('claude 支持角色模型 env 注入（含 1M marker 与 name 键，非角色键剔除）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!,
      providerName: 'claude',
      resolved: { apiKey: 'sk-claude', baseUrl: 'https://api.example.com', model: 'claude-sonnet-4' },
      configBlob: {
        env: {
          ANTHROPIC_DEFAULT_OPUS_MODEL: 'claude-opus-5 [1M]',
          ANTHROPIC_DEFAULT_OPUS_MODEL_NAME: 'Opus 5',
          ANTHROPIC_MODEL: 'claude-unsafe', // 非角色模型，白名单剔除
        },
      },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.env.ANTHROPIC_DEFAULT_OPUS_MODEL).toBe('claude-opus-5 [1M]');
    expect(obj.env.ANTHROPIC_DEFAULT_OPUS_MODEL_NAME).toBe('Opus 5');
    expect(obj.env.ANTHROPIC_MODEL).toBe('claude-sonnet-4'); // resolved 注入覆盖
  });

  it('claude 白名单 env 布尔开关写入字符串（启用保留、非法值剔除）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!,
      providerName: 'claude',
      resolved: { apiKey: 'sk-claude', baseUrl: '', model: '' },
      configBlob: {
        env: {
          ENABLE_TOOL_SEARCH: true,
          DISABLE_AUTOUPDATER: false,
          MY_CUSTOM_KEY: true, // 白名单外，剔除
        },
      },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.env.ENABLE_TOOL_SEARCH).toBe('true');
    expect(obj.env.DISABLE_AUTOUPDATER).toBe('false');
    expect(obj.env.MY_CUSTOM_KEY).toBeUndefined();
  });

  it('claude 配置合并保留磁盘已有用户键，受管 env 键未提供时清理', () => {
    const files = buildConfigFiles(
      {
        preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!,
        providerName: 'claude',
        resolved: { apiKey: 'sk-claude', baseUrl: '', model: '' },
      },
      {
        'claude-settings': JSON.stringify({
          env: {
            ANTHROPIC_DEFAULT_OPUS_MODEL: 'claude-opus-old',
            ANTHROPIC_MODEL: 'claude-sonnet',
            USER_CUSTOM_KEY: 'keep-me',
          },
        }),
      },
    );
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.env.ANTHROPIC_DEFAULT_OPUS_MODEL).toBeUndefined();
    expect(obj.env.ANTHROPIC_MODEL).toBeUndefined();
    expect(obj.env.USER_CUSTOM_KEY).toBe('keep-me');
  });

  it('claude 读取带 JSONC 注释与尾逗号的 settings 保留用户键（不解析成 {}）', () => {
    const files = buildConfigFiles(
      {
        preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!,
        providerName: 'claude',
        resolved: { apiKey: 'sk-claude', baseUrl: '', model: 'claude-sonnet-4' },
      },
      {
        'claude-settings': `{
          // 用户手动配置
          "env": { "USER_CUSTOM_KEY": "keep-me", },
          "model": "user-model",
        }`,
      },
    );
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.env.USER_CUSTOM_KEY).toBe('keep-me');
    expect(obj.model).toBe('user-model');
    expect(obj.env.ANTHROPIC_MODEL).toBe('claude-sonnet-4');
  });

  it('claude baseUrl 带末尾 /v1 时去版本段写入（Claude 二进制自行追加）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!,
      providerName: 'claude',
      resolved: { apiKey: 'sk-claude', baseUrl: 'https://api.example.com/v1', model: 'claude-sonnet-4' },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.env.ANTHROPIC_BASE_URL).toBe('https://api.example.com');
  });

  it('codex baseUrl 缺失 /v1 时补齐（Responses 端点需要完整 /v1）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPENAI_CODEX]!,
      providerName: 'openai',
      resolved: { apiKey: 'sk-codex', baseUrl: 'https://api.example.com', model: 'gpt-5' },
    });
    expect(contentOf(files[0] as CliConfigWriteFile)).toContain('base_url = "https://api.example.com/v1"');
  });

  it('gemini baseUrl 带末尾 /v1beta 时去版本段写入（SDK 自行追加）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.GEMINI_CLI]!,
      providerName: 'gemini',
      resolved: { apiKey: 'sk-gemini', baseUrl: 'https://api.example.com/v1beta', model: 'gemini-2.5-pro' },
    });
    expect(contentOf(files[0] as CliConfigWriteFile)).toContain('GOOGLE_GEMINI_BASE_URL=https://api.example.com');
  });

  it('opencode baseUrl 缺失 /v1 时补齐（AI SDK 需要完整 /v1）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPEN_CODE]!,
      providerName: 'openai',
      resolved: { apiKey: 'sk-open', baseUrl: 'https://api.example.com', model: 'gpt-5' },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.provider['cherry-openai'].options.baseURL).toBe('https://api.example.com/v1');
  });

  it('opencode 按供应商协议推导 npm 包（anthropic/responses）', () => {
    const anthropicFiles = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPEN_CODE]!,
      providerName: 'anthropic',
      apiProtocol: 'anthropic-messages',
      resolved: { apiKey: 'sk-a', baseUrl: 'https://api.example.com/v1', model: 'claude-sonnet-4' },
    });
    const anthropicObj = JSON.parse(contentOf(anthropicFiles[0] as CliConfigWriteFile));
    expect(anthropicObj.provider['cherry-anthropic'].npm).toBe('@ai-sdk/anthropic');

    const responsesFiles = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPEN_CODE]!,
      providerName: 'openai',
      apiProtocol: 'openai-responses',
      resolved: { apiKey: 'sk-r', baseUrl: 'https://api.example.com/v1', model: 'gpt-5' },
    });
    const responsesObj = JSON.parse(contentOf(responsesFiles[0] as CliConfigWriteFile));
    expect(responsesObj.provider['cherry-openai'].npm).toBe('@ai-sdk/openai');
  });

  it('pi 按供应商协议推导 api 类型（anthropic-messages，baseUrl 仅去尾斜杠）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.PI]!,
      providerName: 'anthropic',
      apiProtocol: 'anthropic-messages',
      resolved: { apiKey: 'sk-pi', baseUrl: 'https://api.example.com/v1', model: 'claude-sonnet-4' },
    });
    const models = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(models.providers['cherry-anthropic'].api).toBe('anthropic-messages');
    expect(models.providers['cherry-anthropic'].baseUrl).toBe('https://api.example.com/v1');
  });

  it('codex 生成 codex-config（TOML wire_api）与 codex-auth（apikey）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPENAI_CODEX]!,
      providerName: 'openai',
      resolved: { apiKey: 'sk-codex', baseUrl: 'https://api.example.com/v1', model: 'gpt-5' },
    });
    expect(files.map((f) => f.target)).toEqual(['codex-config', 'codex-auth']);
    const configText = contentOf(files[0] as CliConfigWriteFile);
    expect(configText).toContain('model_provider = "cherry-openai"');
    expect(configText).toContain('wire_api = "responses"');
    const auth = JSON.parse(contentOf(files[1] as CliConfigWriteFile));
    expect(auth.auth_mode).toBe('apikey');
    expect(auth.OPENAI_API_KEY).toBe('sk-codex');
  });

  it('opencode 生成 opencode-config（model 为 <key>/<model> + provider options）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPEN_CODE]!,
      providerName: 'openai',
      resolved: { apiKey: 'sk-open', baseUrl: 'https://api.example.com/v1', model: 'gpt-5' },
    });
    expect(files[0]?.target).toBe('opencode-config');
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.model).toBe('cherry-openai/gpt-5');
    expect(obj.provider['cherry-openai'].options.apiKey).toBe('sk-open');
    expect(obj.provider['cherry-openai'].options.baseURL).toBe('https://api.example.com/v1');
    expect(obj.provider['cherry-openai'].models['gpt-5'].name).toBe('gpt-5');
  });

  it('opencode 写入模型元数据（modelLabel/limit.context/reasoning）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPEN_CODE]!,
      providerName: 'anthropic',
      apiProtocol: 'anthropic-messages',
      resolved: {
        apiKey: 'sk-a',
        baseUrl: 'https://api.example.com/v1',
        model: 'claude-sonnet-4',
        modelLabel: 'Claude Sonnet 4',
        contextWindow: 200000,
        supportsReasoning: true,
      },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    const model = obj.provider['cherry-anthropic'].models['claude-sonnet-4'];
    expect(model.name).toBe('Claude Sonnet 4');
    expect(model.limit).toEqual({ context: 200000 });
    expect(model.reasoning).toBe(true);
    // info anthropic 协议推理模型写 thinking options（与 cherry 对齐）
    expect(model.options).toEqual({ thinking: { budgetTokens: 10000, type: 'enabled' } });
  });

  it('opencode 多模型展开：models 映射写入主模型 + 全部备用模型', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPEN_CODE]!,
      providerName: 'openai',
      resolved: {
        apiKey: 'sk-open',
        baseUrl: 'https://api.example.com/v1',
        model: 'gpt-5',
        modelLabel: 'GPT-5',
        fallbackModels: ['gpt-5-mini', 'o3-mini'],
      },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    const models = obj.provider['cherry-openai'].models;
    expect(Object.keys(models).sort()).toEqual(['gpt-5', 'gpt-5-mini', 'o3-mini']);
    // info 主模型携带展示名，备用模型 name 回退裸 id 避免同名无法区分
    expect(models['gpt-5'].name).toBe('GPT-5');
    expect(models['gpt-5-mini'].name).toBe('gpt-5-mini');
    expect(models['o3-mini'].name).toBe('o3-mini');
    // info 顶层 model 仍指向主模型，默认启动行为不变
    expect(obj.model).toBe('cherry-openai/gpt-5');
  });

  it('opencode 未配置 fallbackModels 时仅写主模型（行为不回归）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPEN_CODE]!,
      providerName: 'openai',
      resolved: { apiKey: 'sk-open', baseUrl: 'https://api.example.com/v1', model: 'gpt-5' },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(Object.keys(obj.provider['cherry-openai'].models)).toEqual(['gpt-5']);
  });

  it('opencode 推理模型按 openai 协议写 reasoningEffort options', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPEN_CODE]!,
      providerName: 'openai',
      resolved: {
        apiKey: 'sk-o',
        baseUrl: 'https://api.example.com/v1',
        model: 'o3-mini',
        supportsReasoning: true,
      },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    const model = obj.provider['cherry-openai'].models['o3-mini'];
    expect(model.reasoning).toBe(true);
    expect(model.options).toEqual({ reasoningEffort: 'medium' });
  });

  it('gemini 生成 gemini-env（dotenv）与 gemini-settings（model.name）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.GEMINI_CLI]!,
      providerName: 'gemini',
      resolved: { apiKey: 'sk-gemini', baseUrl: 'https://api.example.com/v1beta', model: 'gemini-2.5-pro' },
    });
    expect(files.map((f) => f.target)).toEqual(['gemini-env', 'gemini-settings']);
    expect(contentOf(files[0] as CliConfigWriteFile)).toContain('GEMINI_API_KEY=sk-gemini');
    const settings = JSON.parse(contentOf(files[1] as CliConfigWriteFile));
    expect(settings.model.name).toBe('gemini-2.5-pro');
  });

  it('gemini 网关模式 .env 强制注入 GOOGLE_GENAI_API_VERSION=v1beta', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.GEMINI_CLI]!,
      providerName: 'gemini',
      resolved: { apiKey: '', baseUrl: 'http://127.0.0.1:9100', model: 'p1:gemini-2.5-pro' },
      gateway: true,
    });
    expect(contentOf(files[0] as CliConfigWriteFile)).toContain('GOOGLE_GENAI_API_VERSION=v1beta');
  });

  it('qwen 生成 qwen-settings（modelProviders.openai + CHERRY_QWEN_API_KEY）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.QWEN_CODE]!,
      providerName: 'qwen',
      resolved: { apiKey: 'sk-qwen', baseUrl: 'https://api.example.com/v1', model: 'qwen-max' },
    });
    expect(files[0]?.target).toBe('qwen-settings');
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.modelProviders.openai[0].id).toBe('qwen-max');
    expect(obj.modelProviders.openai[0].envKey).toBe('CHERRY_QWEN_API_KEY');
    expect(obj.env.CHERRY_QWEN_API_KEY).toBe('sk-qwen');
  });

  it('qwen 模型展示名写入 modelLabel（缺省回退 id）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.QWEN_CODE]!,
      providerName: 'qwen',
      resolved: {
        apiKey: 'sk-qwen',
        baseUrl: 'https://api.example.com/v1',
        model: 'qwen-max',
        modelLabel: 'Qwen Max',
      },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.modelProviders.openai[0].name).toBe('Qwen Max');
  });

  it('kimi 生成 kimi-config（providers/models/default_model）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.KIMI_CODE]!,
      providerName: 'kimi',
      resolved: { apiKey: 'sk-kimi', baseUrl: 'https://api.example.com/v1', model: 'kimi-k2' },
    });
    expect(files[0]?.target).toBe('kimi-config');
    const configText = contentOf(files[0] as CliConfigWriteFile);
    expect(configText).toContain('default_model = "cherry-kimi"');
    expect(configText).toContain('[providers.cherry-kimi]');
    expect(configText).toContain('api_key = "sk-kimi"');
    expect(configText).toContain('[models.cherry-kimi]');
  });

  it('hermes 生成 hermes-config（yaml model 段）与 hermes-env（真实密钥）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.HERMES]!,
      providerName: 'anthropic',
      apiProtocol: 'anthropic-messages',
      resolved: { apiKey: 'sk-hermes', baseUrl: 'https://api.example.com/v1', model: 'claude-sonnet-4' },
    });
    expect(files.map((f) => f.target)).toEqual(['hermes-config', 'hermes-env']);
    expect(contentOf(files[0] as CliConfigWriteFile)).toContain('provider: custom');
    expect(contentOf(files[0] as CliConfigWriteFile)).toContain('default: claude-sonnet-4');
    // info anthropic 协议 baseUrl 仅裸 host（无版本段，CLI 自行追加）
    expect(contentOf(files[0] as CliConfigWriteFile)).toContain('base_url: https://api.example.com');
    expect(contentOf(files[0] as CliConfigWriteFile)).toContain('api_key: ${YUNA_HERMES_API_KEY}');
    expect(contentOf(files[0] as CliConfigWriteFile)).toContain('api_mode: anthropic_messages');
    expect(contentOf(files[1] as CliConfigWriteFile)).toContain('YUNA_HERMES_API_KEY=sk-hermes');
  });

  // info 网关模式 config.yaml api_key 直填（非 env 引用）+ openai 兼容协议 /v1 保留
  it('hermes 网关模式直填密钥，openai 协议 base_url 补 /v1', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.HERMES]!,
      providerName: 'openai',
      resolved: { apiKey: 'sk-x', baseUrl: 'https://gw.example.com', model: 'm-1' },
      gateway: true,
    });
    const configText = contentOf(files.find((f) => f.target === 'hermes-config') as CliConfigWriteFile);
    expect(configText).toContain('base_url: https://gw.example.com/v1');
    expect(configText).toContain('api_key: sk-x');

    const files2 = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.HERMES]!,
      providerName: 'openai',
      resolved: { apiKey: 'sk-y', baseUrl: 'https://api.example.com', model: 'm-2' },
    });
    expect(contentOf(files2[0] as CliConfigWriteFile)).toContain('base_url: https://api.example.com/v1');
  });

  // info 已有 config.yaml 用户自定义段保留（model 外其他 keys 不动）
  it('hermes 合并保留用户自定义 yaml 段与 .env 既有条目', () => {
    const files = buildConfigFiles(
      {
        preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.HERMES]!,
        providerName: 'openai',
        resolved: { apiKey: 'sk-h', baseUrl: 'https://api.example.com/v1', model: 'm-3' },
      },
      {
        'hermes-config': `telemetry:\n  enabled: true\nmodel:\n  provider: custom\n  default: old-model\n`,
        'hermes-env': `OTHER_VAR=keep\n`,
      },
    );
    const configText = contentOf(files.find((f) => f.target === 'hermes-config') as CliConfigWriteFile);
    expect(configText).toContain('telemetry:');
    expect(configText).toContain('enabled: true');
    expect(configText).toContain('default: m-3');
    const envText = contentOf(files.find((f) => f.target === 'hermes-env') as CliConfigWriteFile);
    expect(envText).toContain('OTHER_VAR=keep');
    expect(envText).toContain('YUNA_HERMES_API_KEY=sk-h');
  });

  it('kimi max_context_size 优先模型目录 contextWindow', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.KIMI_CODE]!,
      providerName: 'kimi',
      resolved: {
        apiKey: 'sk-kimi',
        baseUrl: 'https://api.example.com/v1',
        model: 'kimi-k2',
        contextWindow: 262144,
      },
    });
    expect(contentOf(files[0] as CliConfigWriteFile)).toContain('max_context_size = 262144');
  });

  it('pi 生成 pi-models 与 pi-settings（defaultProvider/defaultModel）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.PI]!,
      providerName: 'pi',
      resolved: { apiKey: 'sk-pi', baseUrl: 'https://api.example.com/v1', model: 'pi-mini' },
    });
    expect(files.map((f) => f.target)).toEqual(['pi-models', 'pi-settings']);
    const models = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(models.providers['cherry-pi'].apiKey).toBe('sk-pi');
    expect(models.providers['cherry-pi'].api).toBe('openai-completions');
    expect(models.providers['cherry-pi'].models[0].id).toBe('pi-mini');
    const settings = JSON.parse(contentOf(files[1] as CliConfigWriteFile));
    expect(settings.defaultProvider).toBe('cherry-pi');
    expect(settings.defaultModel).toBe('pi-mini');
  });

  it('pi 写入模型元数据（name/contextWindow/reasoning）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.PI]!,
      providerName: 'gemini',
      apiProtocol: 'google-gemini',
      resolved: {
        apiKey: 'sk-pi',
        baseUrl: 'https://api.example.com',
        model: 'gemini-2.5-pro',
        modelLabel: 'Gemini 2.5 Pro',
        contextWindow: 1048576,
        supportsReasoning: true,
      },
    });
    const models = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    const model = models.providers['cherry-gemini'].models[0];
    expect(model.name).toBe('Gemini 2.5 Pro');
    expect(model.contextWindow).toBe(1048576);
    expect(model.reasoning).toBe(true);
    expect(models.providers['cherry-gemini'].api).toBe('google-generative-ai');
  });

  it('pi 多模型展开：models 数组主模型置首 + 全部备用模型，defaultModel 仍为主模型', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.PI]!,
      providerName: 'pi',
      resolved: {
        apiKey: 'sk-pi',
        baseUrl: 'https://api.example.com/v1',
        model: 'pi-mini',
        fallbackModels: ['pi-flash', 'pi-pro'],
      },
    });
    const models = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    const modelIds = models.providers['cherry-pi'].models.map(
      (model: { id: string }) => model.id,
    );
    expect(modelIds).toEqual(['pi-mini', 'pi-flash', 'pi-pro']);
    const settings = JSON.parse(contentOf(files[1] as CliConfigWriteFile));
    expect(settings.defaultModel).toBe('pi-mini');
  });

  it('pi 未配置 fallbackModels 时仅写主模型（行为不回归）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.PI]!,
      providerName: 'pi',
      resolved: { apiKey: 'sk-pi', baseUrl: 'https://api.example.com/v1', model: 'pi-mini' },
    });
    const models = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(models.providers['cherry-pi'].models).toHaveLength(1);
    expect(models.providers['cherry-pi'].models[0].id).toBe('pi-mini');
  });

  it('gemini 保留用户手动配置的非可写受管键（preferredEditor 等）', () => {
    const files = buildConfigFiles(
      {
        preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.GEMINI_CLI]!,
        providerName: 'gemini',
        resolved: { apiKey: 'sk-gemini', baseUrl: 'https://api.example.com/v1beta', model: 'gemini-2.5-pro' },
      },
      {
        'gemini-settings': JSON.stringify({
          general: { preferredEditor: 'vscode', checkpointing: { enabled: true } },
        }),
      },
    );
    const settings = JSON.parse(contentOf(files[1] as CliConfigWriteFile));
    expect(settings.general.preferredEditor).toBe('vscode');
    // checkpointing 为可写键，options 未提供时被清理
    expect(settings.general.checkpointing).toBeUndefined();
  });

  it('qoder/copilot（provider-less）返回空数组', () => {
    for (const tool of [CodeCli.QODER_CLI, CodeCli.GITHUB_COPILOT_CLI]) {
      const files = buildConfigFiles({
        preset: CODE_CLI_TOOL_PRESET_MAP[tool]!,
        providerName: tool,
        resolved: { apiKey: 'x', baseUrl: 'https://api.example.com', model: 'm' },
      });
      expect(files).toEqual([]);
    }
  });

  it('所有输出 JSON 可 parse 且不含脱敏字眼', () => {
    const tools = [
      CodeCli.CLAUDE_CODE,
      CodeCli.OPENAI_CODEX,
      CodeCli.OPEN_CODE,
      CodeCli.GEMINI_CLI,
      CodeCli.QWEN_CODE,
      CodeCli.KIMI_CODE,
      CodeCli.PI,
      CodeCli.HERMES,
    ];
    // info TOML/dotenv/yaml 格式文件不做 JSON 解析
    const jsonTargets = new Set(['claude-settings', 'codex-auth', 'opencode-config', 'gemini-settings', 'qwen-settings', 'pi-models', 'pi-settings']);
    for (const tool of tools) {
      const files = buildConfigFiles({
        preset: CODE_CLI_TOOL_PRESET_MAP[tool]!,
        providerName: tool,
        resolved: { apiKey: 'sk-x', baseUrl: 'https://api.example.com', model: 'model-x' },
      });
      for (const file of files) {
        if ('content' in file && file.content !== undefined) {
          expect(file.content).not.toContain('yuan-platform');
          if (jsonTargets.has(file.target)) {
            expect(() => JSON.parse(file.content)).not.toThrow();
          }
        }
      }
    }
  });
});

describe('clearConfigFiles', () => {
  it('claude 清理 managed env keys 保留用户 keys', () => {
    const files = clearConfigFiles(CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!, {
      'claude-settings': JSON.stringify({
        env: { ANTHROPIC_AUTH_TOKEN: 'x', ANTHROPIC_MODEL: 'm', CUSTOM: 'keep' },
      }),
    });
    expect(files[0]?.target).toBe('claude-settings');
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.env.ANTHROPIC_AUTH_TOKEN).toBeUndefined();
    expect(obj.env.ANTHROPIC_MODEL).toBeUndefined();
    expect(obj.env.CUSTOM).toBe('keep');
  });

  it('qwen 清理 platform 注入的 security.auth.selectedType 与 model（用户键保留）', () => {
    const files = clearConfigFiles(CODE_CLI_TOOL_PRESET_MAP[CodeCli.QWEN_CODE]!, {
      'qwen-settings': JSON.stringify({
        security: { auth: { selectedType: 'openai', userKey: 'keep' } },
        model: 'qwen-max',
        preferredEditor: 'cursor',
      }),
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.security.auth.selectedType).toBeUndefined();
    expect(obj.security.auth.userKey).toBe('keep');
    expect(obj.model).toBeUndefined();
    expect(obj.preferredEditor).toBe('cursor');
  });

  it('codex 无现有 auth 时返回 codex-auth 删除指令', () => {
    const files = clearConfigFiles(CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPENAI_CODEX]!, {
      'codex-auth': JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'x' }),
    });
    const auth = files.find((f) => f.target === 'codex-auth');
    expect(auth && 'delete' in auth && auth.delete).toBe(true);
  });

  // info 清理仅当 api_key 为平台受管 env 引用才动 config（用户手填密钥不动）
  it('hermes 清理受管 model 段与 .env 密钥', () => {
    const files = clearConfigFiles(CODE_CLI_TOOL_PRESET_MAP[CodeCli.HERMES]!, {
      'hermes-config': `telemetry:\n  enabled: true\nmodel:\n  provider: custom\n  default: m\n  base_url: https://api.example.com/v1\n  api_key: \${YUNA_HERMES_API_KEY}\n  api_mode: chat_completions\n`,
      'hermes-env': `YUNA_HERMES_API_KEY=sk-h\nOTHER=keep\n`,
    });
    const configText = contentOf(files.find((f) => f.target === 'hermes-config') as CliConfigWriteFile);
    expect(configText).toContain('telemetry:');
    expect(configText).not.toContain('model');
    const envText = contentOf(files.find((f) => f.target === 'hermes-env') as CliConfigWriteFile);
    expect(envText).not.toContain('YUNA_HERMES_API_KEY');
    expect(envText).toContain('OTHER=keep');

    // info 用户手填密钥：不清理 model 段
    const untouched = clearConfigFiles(CODE_CLI_TOOL_PRESET_MAP[CodeCli.HERMES]!, {
      'hermes-config': `model:\n  provider: custom\n  api_key: sk-user-own\n`,
      'hermes-env': '',
    });
    expect(untouched.find((f) => f.target === 'hermes-config')).toBeUndefined();
  });

  it('pi 清理 cherry- 前缀 provider', () => {
    const files = clearConfigFiles(CODE_CLI_TOOL_PRESET_MAP[CodeCli.PI]!, {
      'pi-models': JSON.stringify({ providers: { 'cherry-pi': { apiKey: 'x' }, user: { apiKey: 'y' } } }),
      'pi-settings': JSON.stringify({ defaultProvider: 'cherry-pi', defaultModel: 'm' }),
    });
    const models = JSON.parse(contentOf(files.find((f) => f.target === 'pi-models') as CliConfigWriteFile));
    expect(models.providers['cherry-pi']).toBeUndefined();
    expect(models.providers.user.apiKey).toBe('y');
    const settings = JSON.parse(contentOf(files.find((f) => f.target === 'pi-settings') as CliConfigWriteFile));
    expect(settings.defaultProvider).toBeUndefined();
  });

  it('provider-less 工具 clear 返回空数组', () => {
    for (const tool of [CodeCli.QODER_CLI, CodeCli.GITHUB_COPILOT_CLI]) {
      expect(clearConfigFiles(CODE_CLI_TOOL_PRESET_MAP[tool]!)).toEqual([]);
    }
  });
});

describe('validateExistingConfigsParseable', () => {
  it('空/未定义输入视为可解析', () => {
    expect(validateExistingConfigsParseable({})).toBeNull();
    expect(validateExistingConfigsParseable(undefined as never)).toBeNull();
  });

  it('合法 JSON/TOML/JSONC 配置通过', () => {
    expect(
      validateExistingConfigsParseable({
        'claude-settings': '// 注释\n{ "custom": 1, }',
        'codex-config': 'model = "gpt-5"\n',
        'gemini-env': 'GOOGLE_API_KEY=x',
      }),
    ).toBeNull();
  });

  it('坏 JSON 返回含文件名与修复指引的错误提示', () => {
    const message = validateExistingConfigsParseable({
      'claude-settings': '{ broken',
    });
    expect(message).toContain('Claude settings.json');
    expect(message).toContain('Raw 编辑器');
  });

  it('坏 TOML（codex-config）返回错误提示', () => {
    expect(
      validateExistingConfigsParseable({ 'codex-config': 'model = "unterminated' }),
    ).not.toBeNull();
  });

  it('合法 YAML（hermes-config）通过', () => {
    expect(
      validateExistingConfigsParseable({
        'hermes-config': `model:\n  provider: custom\n  default: m\n`,
      }),
    ).toBeNull();
  });

  it('坏 YAML（hermes-config）返回错误提示', () => {
    expect(
      validateExistingConfigsParseable({
        'hermes-config': 'model:\n  - broken: [unclosed',
      }),
    ).not.toBeNull();
  });
});
