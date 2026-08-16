// info 连接对账纯函数测试（每 CLI 提取规则 + 网关地址哨兵比对 + 容错）

import {
  extractConnectionFromFiles,
  buildConnectionComparison,
} from '../codeCli/connectionAudit';

// info 公共请求体构造
const makeFiles = (files: Record<string, string>) => files;

describe('extractConnectionFromFiles - claude', () => {
  it('从 settings.json 提取 ANTHROPIC_BASE_URL 与 ANTHROPIC_MODEL', () => {
    const files = makeFiles({
      'claude-settings': JSON.stringify({
        env: { ANTHROPIC_BASE_URL: 'https://gw.example', ANTHROPIC_MODEL: 'claude-sonnet-4' },
      }),
    });
    const result = extractConnectionFromFiles('claude-code', files);
    expect(result).toEqual({ baseUrl: 'https://gw.example', model: 'claude-sonnet-4' });
  });

  it('缺文件或 env 段缺失时返回 null 字段', () => {
    const result = extractConnectionFromFiles('claude-code', {});
    expect(result).toEqual({ baseUrl: null, model: null });
  });
});

describe('extractConnectionFromFiles - gemini', () => {
  it('从 .env 提取 base URL 与 settings.json 提取 model.name', () => {
    const files = makeFiles({
      'gemini-env': 'GEMINI_API_KEY=sk\nGOOGLE_GEMINI_BASE_URL=http://127.0.0.1:23333',
      'gemini-settings': JSON.stringify({ model: { name: 'p1:gemini-2.5-flash@yuan' } }),
    });
    const result = extractConnectionFromFiles('gemini-cli', files);
    expect(result).toEqual({ baseUrl: 'http://127.0.0.1:23333', model: 'p1:gemini-2.5-flash@yuan' });
  });
});

describe('extractConnectionFromFiles - codex', () => {
  it('从 config.toml 提取顶层 model 与受管 provider base_url', () => {
    const toml = [
      'model = "gpt-5"',
      '[model_providers.cherry-codex]',
      'base_url = "https://gw.example/v1"',
    ].join('\n');
    const result = extractConnectionFromFiles('openai-codex', { 'codex-config': toml });
    expect(result).toEqual({ baseUrl: 'https://gw.example/v1', model: 'gpt-5' });
  });
});

describe('extractConnectionFromFiles - qwen', () => {
  it('从 settings.json 提取 model.name 与 modelProviders.openai baseUrl', () => {
    const files = makeFiles({
      'qwen-settings': JSON.stringify({
        model: { name: 'qwen3-coder' },
        modelProviders: {
          openai: [
            { id: 'user-model', baseUrl: 'https://user.example/v1' },
            { id: 'qwen3-coder', baseUrl: 'https://gw.example/v1', envKey: 'CHERRY_QWEN_API_KEY' },
          ],
        },
      }),
    });
    const result = extractConnectionFromFiles('qwen-code', files);
    expect(result).toEqual({ baseUrl: 'https://gw.example/v1', model: 'qwen3-coder' });
  });
});

describe('extractConnectionFromFiles - kimi', () => {
  it('从 config.toml 提取 models[cherry-kimi].model 与 providers base_url', () => {
    const toml = [
      'default_model = "cherry-kimi"',
      '[providers.cherry-kimi]',
      'base_url = "https://gw.example/v1"',
      '[models.cherry-kimi]',
      'model = "kimi-k2"',
    ].join('\n');
    const result = extractConnectionFromFiles('kimi-code', { 'kimi-config': toml });
    expect(result).toEqual({ baseUrl: 'https://gw.example/v1', model: 'kimi-k2' });
  });
});

describe('extractConnectionFromFiles - pi', () => {
  it('从 settings.json defaultModel 与 models.json providers baseUrl', () => {
    const files = makeFiles({
      'pi-settings': JSON.stringify({ defaultModel: 'pi-model-x' }),
      'pi-models': JSON.stringify({
        providers: { 'cherry-pi': { baseUrl: 'https://gw.example', models: [{ id: 'pi-model-x' }] } },
      }),
    });
    const result = extractConnectionFromFiles('pi', files);
    expect(result).toEqual({ baseUrl: 'https://gw.example', model: 'pi-model-x' });
  });
});

describe('extractConnectionFromFiles - opencode', () => {
  it('从 opencode.json 提取 key/model 拆分与 provider baseURL', () => {
    const files = makeFiles({
      'opencode-config': JSON.stringify({
        model: 'cherry-opencode/claude-sonnet-4',
        provider: { 'cherry-opencode': { options: { baseURL: 'https://gw.example/v1' } } },
      }),
    });
    const result = extractConnectionFromFiles('opencode', files);
    expect(result).toEqual({ baseUrl: 'https://gw.example/v1', model: 'claude-sonnet-4' });
  });
});

describe('extractConnectionFromFiles - 容错', () => {
  it('JSON 解析失败时字段为 null 不抛错', () => {
    const files = makeFiles({ 'claude-settings': '{broken' });
    expect(extractConnectionFromFiles('claude-code', files)).toEqual({ baseUrl: null, model: null });
  });

  it('TOML 解析失败时字段为 null 不抛错', () => {
    const files = makeFiles({ 'codex-config': '[[[' });
    expect(extractConnectionFromFiles('openai-codex', files)).toEqual({ baseUrl: null, model: null });
  });

  it('未知工具返回 null 字段', () => {
    expect(extractConnectionFromFiles('qoder-cli', {})).toEqual({ baseUrl: null, model: null });
  });
});

describe('buildConnectionComparison - 网关地址比对', () => {
  it('网关地址含哨兵与磁盘一致时 matches 为 true', () => {
    const comparison = buildConnectionComparison(
      { providerId: 'p1', model: 'p1:gemini-2.5-flash@yuan', gateway: true, baseUrl: 'http://127.0.0.1:23333' },
      { baseUrl: 'http://127.0.0.1:23333', model: 'p1:gemini-2.5-flash@yuan' },
    );
    expect(comparison.matches).toBe(true);
  });

  it('模型不一致时 matches 为 false', () => {
    const comparison = buildConnectionComparison(
      { providerId: 'p1', model: 'p1:claude-sonnet-4', gateway: true, baseUrl: 'http://127.0.0.1:23333' },
      { baseUrl: 'http://127.0.0.1:23333', model: 'other:model' },
    );
    expect(comparison.matches).toBe(false);
  });

  it('磁盘无配置（onDisk 为 null）时 matches 为 false', () => {
    const comparison = buildConnectionComparison(
      { providerId: 'p1', model: 'p1:claude-sonnet-4', gateway: true, baseUrl: 'http://127.0.0.1:23333' },
      null,
    );
    expect(comparison.matches).toBe(false);
  });

  it('非网关模式裸模型名与磁盘一致时 matches 为 true', () => {
    const comparison = buildConnectionComparison(
      { providerId: 'p1', model: 'claude-sonnet-4', gateway: false, baseUrl: 'https://real.example' },
      { baseUrl: 'https://real.example', model: 'claude-sonnet-4' },
    );
    expect(comparison.matches).toBe(true);
  });
});
