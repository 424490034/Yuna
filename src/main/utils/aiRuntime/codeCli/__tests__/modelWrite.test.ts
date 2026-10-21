// info 编程 CLI 模型写入正确性测试（地址格式 / 角色模型优先 / 1M 标记 / 密钥引用 / 配置块过滤）

import { CodeCli } from '../../../../../shared/types/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../shared/data/presets/codeCliTools';
import { buildConfigFiles } from '../configBuilders';
import { buildOwnLoginFiles } from '../configOwnLogin';
import { sanitizeCliConfigBlob } from '../sanitize';
import { stripClaudeOneMMarker } from '../claudeModels';
import { isHermesManagedRef } from '../configBuilders/hermes';
import { formatGatewayModelId } from '../../../../../shared/utils/apiGateway';
import type { CliConfigWriteFile } from '../configBuilders/context';

// info 从写文件联合类型中取出必有 content
function contentOf(file: CliConfigWriteFile): string {
  return 'content' in file && file.content !== undefined ? file.content : '';
}

// info 找到指定 target 的写文件
function fileOf(
  files: CliConfigWriteFile[],
  target: string,
): CliConfigWriteFile | undefined {
  return files.find((file) => file.target === target);
}

describe('网关模型地址格式（写盘与启动一致）', () => {
  it('供应商标识含冒号时地址格式化抛错', () => {
    expect(() => formatGatewayModelId('corp:west', 'model-1')).toThrow(/contains ":"/);
  });

  it('正常供应商标识产出单冒号地址', () => {
    expect(formatGatewayModelId('deepseek', 'deepseek-chat')).toBe(
      'deepseek:deepseek-chat',
    );
  });
});

describe('Claude 角色模型优先（主模型让位）', () => {
  it('角色模型存在时不写主模型键', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!,
      providerName: 'claude',
      resolved: {
        apiKey: 'sk-claude',
        baseUrl: 'https://api.example.com',
        model: 'claude-sonnet-4',
      },
      configBlob: {
        env: {
          ANTHROPIC_DEFAULT_OPUS_MODEL: 'claude-opus-5',
          ANTHROPIC_DEFAULT_OPUS_MODEL_NAME: 'Opus 5',
        },
      },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    // info 角色模型存在 → 主模型键必须缺席，避免主模型覆盖角色模型
    expect(obj.env.ANTHROPIC_MODEL).toBeUndefined();
    expect(obj.env.ANTHROPIC_DEFAULT_OPUS_MODEL).toBe('claude-opus-5');
    expect(obj.env.ANTHROPIC_DEFAULT_OPUS_MODEL_NAME).toBe('Opus 5');
  });

  it('无角色模型时正常写主模型键', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!,
      providerName: 'claude',
      resolved: {
        apiKey: 'sk-claude',
        baseUrl: 'https://api.example.com',
        model: 'claude-sonnet-4',
      },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.env.ANTHROPIC_MODEL).toBe('claude-sonnet-4');
  });

  it('角色名伴随键剥离 1M 标记（模型键保留标记）', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.CLAUDE_CODE]!,
      providerName: 'claude',
      resolved: {
        apiKey: 'sk-claude',
        baseUrl: 'https://api.example.com',
        model: '',
      },
      configBlob: {
        env: {
          ANTHROPIC_DEFAULT_OPUS_MODEL: 'claude-opus-5[1M]',
          ANTHROPIC_DEFAULT_OPUS_MODEL_NAME: 'claude-opus-5[1M]',
        },
      },
    });
    const obj = JSON.parse(contentOf(files[0] as CliConfigWriteFile));
    expect(obj.env.ANTHROPIC_DEFAULT_OPUS_MODEL).toBe('claude-opus-5[1M]');
    expect(obj.env.ANTHROPIC_DEFAULT_OPUS_MODEL_NAME).toBe('claude-opus-5');
  });
});

describe('1M 标记去空格（主进程侧）', () => {
  it('剥离带空格的标记', () => {
    expect(stripClaudeOneMMarker('claude-opus-5 [1M]')).toBe('claude-opus-5');
  });

  it('剥离不带空格的标记', () => {
    expect(stripClaudeOneMMarker('claude-opus-5[1M]')).toBe('claude-opus-5');
  });

  it('大小写不敏感', () => {
    expect(stripClaudeOneMMarker('claude-opus-5[1m]')).toBe('claude-opus-5');
  });
});

describe('Hermes 密钥引用（网关与直连一致走 env 引用）', () => {
  it('网关模式写 env 引用而非明文', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.HERMES]!,
      providerName: 'hermes',
      resolved: {
        apiKey: 'gw-key-plaintext',
        baseUrl: 'http://127.0.0.1:23333',
        model: 'hermes-3',
      },
      gateway: true,
    });
    const yamlText = contentOf(
      fileOf(files, 'hermes-config') as CliConfigWriteFile,
    );
    // info 网关模式不得把明文密钥写进 config.yaml
    expect(yamlText).not.toContain('gw-key-plaintext');
    expect(yamlText).toContain('${YUNA_HERMES_API_KEY}');
    // info 真实密钥统一落 .env
    expect(contentOf(fileOf(files, 'hermes-env') as CliConfigWriteFile)).toContain(
      'YUNA_HERMES_API_KEY=gw-key-plaintext',
    );
  });

  it('直连模式写 env 引用且密钥落 .env', () => {
    const files = buildConfigFiles({
      preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.HERMES]!,
      providerName: 'hermes',
      resolved: {
        apiKey: 'sk-real',
        baseUrl: 'https://api.example.com',
        model: 'hermes-3',
      },
    });
    const yamlText = contentOf(
      fileOf(files, 'hermes-config') as CliConfigWriteFile,
    );
    expect(yamlText).not.toContain('sk-real');
    expect(yamlText).toContain('${YUNA_HERMES_API_KEY}');
  });

  it('受管引用判定对 env 引用成立', () => {
    expect(isHermesManagedRef('${YUNA_HERMES_API_KEY}')).toBe(true);
    expect(isHermesManagedRef('sk-plain')).toBe(false);
  });
});

describe('Pi / Hermes 配置块过滤', () => {
  it('Pi 配置块不透传任意键', () => {
    const result = sanitizeCliConfigBlob('pi', {
      evil: 'value',
      another: { nested: true },
    });
    expect(result).toEqual({});
  });

  it('Hermes 配置块不透传任意键', () => {
    const result = sanitizeCliConfigBlob('hermes', {
      evil: 'value',
    });
    expect(result).toEqual({});
  });

  it('Antigravity 配置块不透传任意键', () => {
    const result = sanitizeCliConfigBlob('antigravity-cli', {
      evil: 'value',
    });
    expect(result).toEqual({});
  });

  it('Codex 配置块仍按白名单保留受管字段', () => {
    const result = sanitizeCliConfigBlob('openai-codex', {
      goalMode: true,
      evil: 'value',
    });
    expect(result).toEqual({ goalMode: true });
  });
});

describe('自身登录清理解析一致性', () => {
  it('Hermes 自身登录走清理链路（移除受管引用）', () => {
    const files = buildOwnLoginFiles(
      {
        preset: CODE_CLI_TOOL_PRESET_MAP[CodeCli.HERMES]!,
        providerName: 'hermes',
        configBlob: {},
      },
      {
        'hermes-config': 'model:\n  provider: custom\n  default: hermes-3\n  api_key: ${YUNA_HERMES_API_KEY}\n',
        'hermes-env': 'YUNA_HERMES_API_KEY=sk-real\n',
      },
    );
    const yamlText = contentOf(
      fileOf(files, 'hermes-config') as CliConfigWriteFile,
    );
    expect(yamlText).not.toContain('YUNA_HERMES_API_KEY');
    expect(contentOf(fileOf(files, 'hermes-env') as CliConfigWriteFile)).not.toContain(
      'YUNA_HERMES_API_KEY',
    );
  });
});
