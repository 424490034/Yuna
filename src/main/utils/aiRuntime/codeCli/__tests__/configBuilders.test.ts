// info 配置生成 builders 测试（9 工具 build/clear）

import { CodeCli } from '../../../../../shared/types/codeCli';
import type { CliConfigWriteFile } from '../../../../../shared/types/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../shared/data/presets/codeCliTools';
import { buildConfigFiles, clearConfigFiles, validateExistingConfigsParseable } from '../configBuilders';
import { parseDocument } from 'yaml';
import { parse as parseToml } from 'smol-toml';

// info 解析 yaml 文本为文档（断言用）
function parseYamlDocument(text: string) {
  return parseDocument(text);
}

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
  // info opencode schema：local command 为完整 argv 数组 + environment 字段名 + enabled 必填
  it('opencode 合并平台 MCP 投影到顶层 mcp（argv 数组形状）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPEN_CODE]!,
      providerName: 'test',
      resolved: { apiKey: 'sk', baseUrl: 'https://api.example.com/v1', model: 'm-1' },
      platformMcp: {
        map: {
          'local-svc': { type: 'local', command: ['npx', '-y', 'svc'], enabled: true },
          'remote-svc': { type: 'remote', url: 'https://mcp.example.com', enabled: true },
        },
      },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.mcp).toEqual({
      'local-svc': { type: 'local', command: ['npx', '-y', 'svc'], enabled: true },
      'remote-svc': { type: 'remote', url: 'https://mcp.example.com', enabled: true },
    });
  });

  // info 存量坏条目自愈：历史投影曾写 command:"npx" 字符串 + args 分离 + env + 无 enabled，
  // info 合并前归一化为合法形状，避免"用户手修 → 平台写回坏条目"复发
  it('opencode 磁盘存量坏条目自愈归一化（argv 合并 / environment 迁移 / 补 enabled）', () => {
    const files = buildConfigFiles(
      {
        preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPEN_CODE]!,
        providerName: 'test',
        resolved: { apiKey: 'sk', baseUrl: 'https://api.example.com/v1', model: 'm-1' },
      },
      {
        'opencode-config': JSON.stringify({
          mcp: {
            'desktop-commander': {
              type: 'local',
              command: 'npx',
              args: ['-y', '@wonderwhy-er/desktop-commander'],
              env: { LEGACY: '1' },
            },
            'zai-mcp-server': {
              type: 'local',
              command: ['npx', '-y', '@z_ai/mcp-server'],
              environment: { Z_AI_MODE: 'ZHIPU' },
            },
          },
        }),
      },
    );
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.mcp['desktop-commander']).toEqual({
      type: 'local',
      command: ['npx', '-y', '@wonderwhy-er/desktop-commander'],
      environment: { LEGACY: '1' },
      enabled: true,
    });
    // info 合法条目原样保留（command 已为数组不并入 args，最小干预）
    expect(obj.mcp['zai-mcp-server']).toEqual({
      type: 'local',
      command: ['npx', '-y', '@z_ai/mcp-server'],
      environment: { Z_AI_MODE: 'ZHIPU' },
      enabled: true,
    });
  });

  // info antigravity 凭据仅 env 注入、不写盘：无 builder 分支，走 default 返回空数组
  it('antigravity（env 注入型）不产出配置文件', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.ANTIGRAVITY_CLI]!,
      providerName: 'antigravity',
      resolved: { apiKey: 'sk-antigravity', baseUrl: 'https://api.example.com', model: 'gemini-2.5-pro' },
    });
    expect(files).toEqual([]);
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
    // info 角色模型优先：已配置详细角色模型时主模型键让位，避免主模型覆盖角色模型
    expect(obj.env.ANTHROPIC_MODEL).toBeUndefined();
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

  it('qwen baseUrl 缺失 /v1 时补齐（openai 兼容端点需要完整 /v1）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.QWEN_CODE]!,
      providerName: 'qwen',
      resolved: { apiKey: 'sk-qwen', baseUrl: 'https://api.example.com', model: 'qwen-max' },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.modelProviders.openai[0].baseUrl).toBe('https://api.example.com/v1');
  });

  it('opencode baseUrl 缺失 /v1 时补齐（AI SDK 需要完整 /v1）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPEN_CODE]!,
      providerName: 'openai',
      resolved: { apiKey: 'sk-open', baseUrl: 'https://api.example.com', model: 'gpt-5' },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.provider['yuna-openai'].options.baseURL).toBe('https://api.example.com/v1');
  });

  it('opencode 按供应商协议推导 npm 包（anthropic/responses）', () => {
    const anthropicFiles = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPEN_CODE]!,
      providerName: 'anthropic',
      apiProtocol: 'anthropic-messages',
      resolved: { apiKey: 'sk-a', baseUrl: 'https://api.example.com/v1', model: 'claude-sonnet-4' },
    });
    const anthropicObj = JSON.parse(contentOf(anthropicFiles[0] as CliConfigWriteFile));
    expect(anthropicObj.provider['yuna-anthropic'].npm).toBe('@ai-sdk/anthropic');

    const responsesFiles = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPEN_CODE]!,
      providerName: 'openai',
      apiProtocol: 'openai-responses',
      resolved: { apiKey: 'sk-r', baseUrl: 'https://api.example.com/v1', model: 'gpt-5' },
    });
    const responsesObj = JSON.parse(contentOf(responsesFiles[0] as CliConfigWriteFile));
    expect(responsesObj.provider['yuna-openai'].npm).toBe('@ai-sdk/openai');
  });

  // info 多模态开关：图片输入时主模型与备用模型条目均写 modalities（备用按主模型能力兜底）
  it('opencode supportsImage 时写 modalities（主模型与备用模型同步）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPEN_CODE]!,
      providerName: 'openai',
      resolved: {
        apiKey: 'sk-open',
        baseUrl: 'https://api.example.com/v1',
        model: 'gpt-5',
        supportsImage: true,
        fallbackModels: ['alt-1'],
      },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    const models = obj.provider['yuna-openai'].models as Record<string, Record<string, unknown>>;
    // info 主模型与备用模型条目都声明图片输入能力（schema：input/output 均必填，输出固定 text）
    expect(models['gpt-5'].modalities).toEqual({
      input: ['text', 'image'],
      output: ['text'],
    });
    expect(models['alt-1'].modalities).toEqual({
      input: ['text', 'image'],
      output: ['text'],
    });
  });

  // info 多模态开关缺省/关闭：不注入 modalities 键（保持既有写盘形状，不回归）
  it('opencode supportsImage 缺省或 false 时不写 modalities', () => {
    const defaultFiles = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPEN_CODE]!,
      providerName: 'openai',
      resolved: { apiKey: 'sk-open', baseUrl: 'https://api.example.com/v1', model: 'gpt-5' },
    });
    const defaultObj = JSON.parse(contentOf(defaultFiles[0] as CliConfigWriteFile));
    expect(defaultObj.provider['yuna-openai'].models['gpt-5'].modalities).toBeUndefined();

    const falseFiles = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPEN_CODE]!,
      providerName: 'openai',
      resolved: {
        apiKey: 'sk-open',
        baseUrl: 'https://api.example.com/v1',
        model: 'gpt-5',
        supportsImage: false,
      },
    });
    const falseObj = JSON.parse(contentOf(falseFiles[0] as CliConfigWriteFile));
    expect(falseObj.provider['yuna-openai'].models['gpt-5'].modalities).toBeUndefined();
  });

  it('pi 按供应商协议推导 api 类型（anthropic-messages，baseUrl 仅去尾斜杠）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.PI]!,
      providerName: 'anthropic',
      apiProtocol: 'anthropic-messages',
      resolved: { apiKey: 'sk-pi', baseUrl: 'https://api.example.com/v1', model: 'claude-sonnet-4' },
    });
    const models = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(models.providers['yuna-anthropic'].api).toBe('anthropic-messages');
    expect(models.providers['yuna-anthropic'].baseUrl).toBe('https://api.example.com/v1');
  });

  it('codex 生成 codex-config（TOML wire_api）与 codex-auth（apikey）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPENAI_CODEX]!,
      providerName: 'openai',
      resolved: { apiKey: 'sk-codex', baseUrl: 'https://api.example.com/v1', model: 'gpt-5' },
    });
    expect(files.map((f) => f.target)).toEqual(['codex-config', 'codex-auth']);
    const configText = contentOf(files[0] as CliConfigWriteFile);
    expect(configText).toContain('model_provider = "yuna-openai"');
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
    expect(obj.model).toBe('yuna-openai/gpt-5');
    expect(obj.provider['yuna-openai'].options.apiKey).toBe('sk-open');
    expect(obj.provider['yuna-openai'].options.baseURL).toBe('https://api.example.com/v1');
    expect(obj.provider['yuna-openai'].models['gpt-5'].name).toBe('gpt-5');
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
    const model = obj.provider['yuna-anthropic'].models['claude-sonnet-4'];
    expect(model.name).toBe('Claude Sonnet 4');
    expect(model.limit).toEqual({ context: 200000 });
    expect(model.reasoning).toBe(true);
    // info anthropic 协议推理模型写 thinking options（与平台推理行为一致）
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
    const models = obj.provider['yuna-openai'].models;
    expect(Object.keys(models).sort()).toEqual(['gpt-5', 'gpt-5-mini', 'o3-mini']);
    // info 主模型携带展示名，备用模型 name 回退裸 id 避免同名无法区分
    expect(models['gpt-5'].name).toBe('GPT-5');
    expect(models['gpt-5-mini'].name).toBe('gpt-5-mini');
    expect(models['o3-mini'].name).toBe('o3-mini');
    // info 顶层 model 仍指向主模型，默认启动行为不变
    expect(obj.model).toBe('yuna-openai/gpt-5');
  });

  it('opencode 未配置 fallbackModels 时仅写主模型（行为不回归）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPEN_CODE]!,
      providerName: 'openai',
      resolved: { apiKey: 'sk-open', baseUrl: 'https://api.example.com/v1', model: 'gpt-5' },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(Object.keys(obj.provider['yuna-openai'].models)).toEqual(['gpt-5']);
  });

  // info 面板「启用推理」开关：模型未标记推理能力时也强制写入 reasoning
  it('opencode 推理开关开启时对非推理模型强制写 reasoning', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPEN_CODE]!,
      providerName: 'openai',
      resolved: { apiKey: 'sk-o', baseUrl: 'https://api.example.com/v1', model: 'gpt-4o' },
      configBlob: { env: { OPENCODE_REASONING: 'true' } },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.provider['yuna-openai'].models['gpt-4o'].reasoning).toBe(true);
  });

  it('opencode 推理开关关闭且模型无推理能力时不写 reasoning', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.OPEN_CODE]!,
      providerName: 'openai',
      resolved: { apiKey: 'sk-o', baseUrl: 'https://api.example.com/v1', model: 'gpt-4o' },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.provider['yuna-openai'].models['gpt-4o'].reasoning).toBeUndefined();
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
    const model = obj.provider['yuna-openai'].models['o3-mini'];
    expect(model.reasoning).toBe(true);
    expect(model.options).toEqual({ reasoningEffort: 'medium' });
  });

  it('qwen 生成 qwen-settings（modelProviders.openai + YUNA_QWEN_API_KEY）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.QWEN_CODE]!,
      providerName: 'qwen',
      resolved: { apiKey: 'sk-qwen', baseUrl: 'https://api.example.com/v1', model: 'qwen-max' },
    });
    expect(files[0]?.target).toBe('qwen-settings');
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.modelProviders.openai[0].id).toBe('qwen-max');
    expect(obj.modelProviders.openai[0].envKey).toBe('YUNA_QWEN_API_KEY');
    expect(obj.env.YUNA_QWEN_API_KEY).toBe('sk-qwen');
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
    expect(configText).toContain('default_model = "yuna-kimi"');
    expect(configText).toContain('[providers.yuna-kimi]');
    expect(configText).toContain('api_key = "sk-kimi"');
    expect(configText).toContain('[models.yuna-kimi]');
  });

  // info Kimi 备用模型展开：主模型条目不动，备选以 providerKey/model 为 key 追加（default_model 引用不破坏）
  it('kimi 展开 fallbackModels（备选条目追加，主模型引用不变）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.KIMI_CODE]!,
      providerName: 'kimi',
      resolved: {
        apiKey: 'sk-kimi',
        baseUrl: 'https://api.example.com/v1',
        model: 'kimi-k2',
        fallbackModels: ['alt-1', 'alt-2'],
      },
    });
    const obj = parseToml(contentOf(files[0] as CliConfigWriteFile)) as {
      default_model: string;
      models: Record<string, { provider: string; model: string; max_context_size: number }>;
    };
    // info 主模型条目与 default_model 引用保持不变
    expect(obj.default_model).toBe('yuna-kimi');
    expect(obj.models['yuna-kimi'].model).toBe('kimi-k2');
    // info 备用模型以 providerKey/model 为 key 追加条目（同一供应商账户共用上下文窗口兜底）
    expect(obj.models['yuna-kimi/alt-1']).toEqual({
      provider: 'yuna-kimi',
      model: 'alt-1',
      max_context_size: 128000,
    });
    expect(obj.models['yuna-kimi/alt-2']).toEqual({
      provider: 'yuna-kimi',
      model: 'alt-2',
      max_context_size: 128000,
    });
  });

  it('kimi 未配置 fallbackModels 时仅写主模型（行为不回归）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.KIMI_CODE]!,
      providerName: 'kimi',
      resolved: { apiKey: 'sk-kimi', baseUrl: 'https://api.example.com/v1', model: 'kimi-k2' },
    });
    const obj = parseToml(contentOf(files[0] as CliConfigWriteFile)) as {
      models: Record<string, unknown>;
    };
    expect(Object.keys(obj.models)).toEqual(['yuna-kimi']);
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

  // info 网关模式密钥统一写 env 引用（真实密钥落 .env）+ openai 兼容协议 /v1 保留
  it('hermes 网关模式写 env 引用，openai 协议 base_url 补 /v1', () => {    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.HERMES]!,
      providerName: 'openai',
      resolved: { apiKey: 'sk-x', baseUrl: 'https://gw.example.com', model: 'm-1' },
      gateway: true,
    });
    const configText = contentOf(files.find((f) => f.target === 'hermes-config') as CliConfigWriteFile);
    expect(configText).toContain('base_url: https://gw.example.com/v1');
    // info config.yaml 只留 env 引用，明文密钥不落 yaml（清理侧据此识别受管段）
    expect(configText).toContain('api_key: ${YUNA_HERMES_API_KEY}');
    expect(configText).not.toContain('api_key: sk-x');
    const envText = contentOf(files.find((f) => f.target === 'hermes-env') as CliConfigWriteFile);
    expect(envText).toContain('YUNA_HERMES_API_KEY=sk-x');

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

  // info MiniMax Code：custom_provider 受管条目 + defaultModel 引用；anthropic 协议去版本段
  it('minimax 生成 minimax-config（custom_provider + defaultModel，anthropic 协议）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.MINIMAX_CODE]!,
      providerName: 'minimax',
      apiProtocol: 'anthropic-messages',
      resolved: { apiKey: 'sk-mm', baseUrl: 'https://api.example.com/v1', model: 'MiniMax-M2' },
    });
    expect(files).toHaveLength(1);
    expect(files[0]?.target).toBe('minimax-config');
    const parsed = parseYamlDocument(contentOf(files[0] as CliConfigWriteFile));
    expect(parsed.getIn(['custom_provider', 'yuna-minimax', 'api'])).toBe('anthropic-messages');
    expect(parsed.getIn(['custom_provider', 'yuna-minimax', 'name'])).toBe('minimax');
    expect(parsed.getIn(['custom_provider', 'yuna-minimax', 'options', 'apiKey'])).toBe('sk-mm');
    expect(parsed.getIn(['custom_provider', 'yuna-minimax', 'options', 'baseURL'])).toBe(
      'https://api.example.com',
    );
    expect(parsed.toJS().custom_provider['yuna-minimax'].models).toEqual({ 'MiniMax-M2': {} });
    expect(parsed.get('defaultModel')).toBe('custom_provider:yuna-minimax/MiniMax-M2');
  });

  // info openai 系协议：api 映射 + baseUrl 补 /v1
  it('minimax 按供应商协议映射 api 并补齐 /v1', () => {
    const responses = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.MINIMAX_CODE]!,
      providerName: 'openai',
      apiProtocol: 'openai-responses',
      resolved: { apiKey: 'sk-a', baseUrl: 'https://api.example.com', model: 'gpt-5' },
    });
    const responsesDoc = parseYamlDocument(contentOf(responses[0] as CliConfigWriteFile));
    expect(responsesDoc.getIn(['custom_provider', 'yuna-openai', 'api'])).toBe('openai-responses');
    expect(responsesDoc.getIn(['custom_provider', 'yuna-openai', 'options', 'baseURL'])).toBe(
      'https://api.example.com/v1',
    );

    const chat = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.MINIMAX_CODE]!,
      providerName: 'openai',
      resolved: { apiKey: 'sk-b', baseUrl: 'https://api.example.com', model: 'gpt-4o' },
    });
    const chatDoc = parseYamlDocument(contentOf(chat[0] as CliConfigWriteFile));
    expect(chatDoc.getIn(['custom_provider', 'yuna-openai', 'api'])).toBe('openai-completions');
  });

  // info 历史切换残留的受管条目被循环清理，用户自建供应商与注释保留
  it('minimax 循环清理历史受管条目并保留用户自建供应商', () => {
    const existingYaml = [
      '# 用户注释保留',
      'custom_provider:',
      '  yuna-old-key:',
      '    api: anthropic-messages',
      '  my-own:',
      '    api: openai-completions',
      '    name: mine',
      'defaultModel: custom_provider:yuna-old-key/old-model',
      '',
    ].join('\n');
    const files = buildConfigFiles(
      {
        preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.MINIMAX_CODE]!,
        providerName: 'minimax',
        apiProtocol: 'anthropic-messages',
        resolved: { apiKey: 'sk-mm', baseUrl: 'https://api.example.com', model: 'MiniMax-M2' },
      },
      { 'minimax-config': existingYaml },
    );
    const text = contentOf(files[0] as CliConfigWriteFile);
    expect(text).toContain('# 用户注释保留');
    const parsed = parseYamlDocument(text);
    expect(parsed.getIn(['custom_provider', 'yuna-old-key'])).toBeUndefined();
    expect(parsed.getIn(['custom_provider', 'my-own', 'name'])).toBe('mine');
    expect(parsed.getIn(['custom_provider', 'yuna-minimax', 'api'])).toBe('anthropic-messages');
    expect(parsed.get('defaultModel')).toBe('custom_provider:yuna-minimax/MiniMax-M2');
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
    expect(models.providers['yuna-pi'].apiKey).toBe('sk-pi');
    expect(models.providers['yuna-pi'].api).toBe('openai-completions');
    expect(models.providers['yuna-pi'].models[0].id).toBe('pi-mini');
    const settings = JSON.parse(contentOf(files[1] as CliConfigWriteFile));
    expect(settings.defaultProvider).toBe('yuna-pi');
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
    const model = models.providers['yuna-gemini'].models[0];
    expect(model.name).toBe('Gemini 2.5 Pro');
    expect(model.contextWindow).toBe(1048576);
    expect(model.reasoning).toBe(true);
    expect(models.providers['yuna-gemini'].api).toBe('google-generative-ai');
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
    const modelIds = models.providers['yuna-pi'].models.map(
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
    expect(models.providers['yuna-pi'].models).toHaveLength(1);
    expect(models.providers['yuna-pi'].models[0].id).toBe('pi-mini');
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
      CodeCli.QWEN_CODE,
      CodeCli.KIMI_CODE,
      CodeCli.PI,
      CodeCli.HERMES,
    ];
    // info TOML/dotenv/yaml 格式文件不做 JSON 解析
    const jsonTargets = new Set(['claude-settings', 'codex-auth', 'opencode-config', 'qwen-settings', 'pi-models', 'pi-settings']);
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
    // info 顶层 model 为字符串（用户自配写法）时保留；仅指向平台注入模型才清理
    expect(obj.model).toBe('qwen-max');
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

  it('pi 清理 yuna- 前缀 provider', () => {
    const files = clearConfigFiles(CODE_CLI_TOOL_PRESET_MAP[CodeCli.PI]!, {
      'pi-models': JSON.stringify({ providers: { 'yuna-pi': { apiKey: 'x' }, user: { apiKey: 'y' } } }),
      'pi-settings': JSON.stringify({ defaultProvider: 'yuna-pi', defaultModel: 'm' }),
    });
    const models = JSON.parse(contentOf(files.find((f) => f.target === 'pi-models') as CliConfigWriteFile));
    expect(models.providers['yuna-pi']).toBeUndefined();
    expect(models.providers.user.apiKey).toBe('y');
    const settings = JSON.parse(contentOf(files.find((f) => f.target === 'pi-settings') as CliConfigWriteFile));
    expect(settings.defaultProvider).toBeUndefined();
  });

  it('provider-less 工具 clear 返回空数组', () => {
    for (const tool of [CodeCli.QODER_CLI, CodeCli.GITHUB_COPILOT_CLI]) {
      expect(clearConfigFiles(CODE_CLI_TOOL_PRESET_MAP[tool]!)).toEqual([]);
    }
  });

  // info MiniMax 清理：循环移除全部受管条目 + 指向它们的 defaultModel
  // info 顶层 model 仅在指向平台注入模型时清理（用户自选模型保留）
  it('qwen 清理时保留用户自选顶层 model', () => {
    const files = clearConfigFiles(CODE_CLI_TOOL_PRESET_MAP[CodeCli.QWEN_CODE]!, {
      'qwen-settings': JSON.stringify({
        model: { name: 'user-model' },
        modelProviders: {
          openai: [
            { id: 'user-model', name: 'user-model', baseUrl: 'https://user.example.com', envKey: 'USER_KEY' },
            { id: 'yuna-model', name: 'Yuna Model', baseUrl: 'https://gw.example.com/v1', envKey: 'YUNA_QWEN_API_KEY' },
          ],
        },
        env: { YUNA_QWEN_API_KEY: 'sk-x' },
      }),
    });
    const obj = JSON.parse(contentOf(files.find((f) => f.target === 'qwen-settings') as CliConfigWriteFile));
    expect(obj.model).toEqual({ name: 'user-model' });
    expect(obj.modelProviders.openai).toEqual([
      { id: 'user-model', name: 'user-model', baseUrl: 'https://user.example.com', envKey: 'USER_KEY' },
    ]);
  });

  it('qwen 清理时移除指向平台注入模型的顶层 model', () => {
    const files = clearConfigFiles(CODE_CLI_TOOL_PRESET_MAP[CodeCli.QWEN_CODE]!, {
      'qwen-settings': JSON.stringify({
        model: { name: 'yuna-model' },
        modelProviders: {
          openai: [{ id: 'yuna-model', name: 'Yuna Model', envKey: 'YUNA_QWEN_API_KEY' }],
        },
        env: { YUNA_QWEN_API_KEY: 'sk-x' },
      }),
    });
    const obj = JSON.parse(contentOf(files.find((f) => f.target === 'qwen-settings') as CliConfigWriteFile));
    expect(obj.model).toBeUndefined();
    expect(obj.modelProviders.openai).toEqual([]);
  });

  it('minimax 清理受管 custom_provider 与 defaultModel，保留用户配置', () => {    const existingYaml = [
      '# 用户注释保留',
      'custom_provider:',
      '  yuna-minimax:',
      '    api: anthropic-messages',
      '  my-own:',
      '    name: mine',
      'defaultModel: custom_provider:yuna-minimax/MiniMax-M2',
      '',
    ].join('\n');
    const files = clearConfigFiles(CODE_CLI_TOOL_PRESET_MAP[CodeCli.MINIMAX_CODE]!, {
      'minimax-config': existingYaml,
    });
    expect(files).toHaveLength(1);
    const text = contentOf(files[0] as CliConfigWriteFile);
    expect(text).toContain('# 用户注释保留');
    const parsed = parseYamlDocument(text);
    expect(parsed.getIn(['custom_provider', 'yuna-minimax'])).toBeUndefined();
    expect(parsed.getIn(['custom_provider', 'my-own', 'name'])).toBe('mine');
    expect(parsed.get('defaultModel')).toBeUndefined();
  });

  it('minimax defaultModel 指向用户自建供应商时保留', () => {
    const existingYaml = [
      'custom_provider:',
      '  yuna-minimax:',
      '    api: anthropic-messages',
      '  my-own:',
      '    name: mine',
      'defaultModel: custom_provider:my-own/my-model',
      '',
    ].join('\n');
    const files = clearConfigFiles(CODE_CLI_TOOL_PRESET_MAP[CodeCli.MINIMAX_CODE]!, {
      'minimax-config': existingYaml,
    });
    const parsed = parseYamlDocument(contentOf(files[0] as CliConfigWriteFile));
    expect(parsed.get('defaultModel')).toBe('custom_provider:my-own/my-model');
  });

  it('minimax 无受管条目时不产出写文件', () => {
    const files = clearConfigFiles(CODE_CLI_TOOL_PRESET_MAP[CodeCli.MINIMAX_CODE]!, {
      'minimax-config': 'custom_provider:\n  my-own:\n    name: mine\n',
    });
    expect(files).toEqual([]);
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
