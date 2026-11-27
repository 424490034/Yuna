/**
 * @jest-environment node
 */
/**
 * 项目密钥配置测试 — plain/regex 命中、解析失败脱敏降级、环境收集并入
 */

import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createSecretObfuscator } from '../../../core/secrets/obfuscatorCore';
import { loadProjectSecrets, projectSecretsFilePath } from '../projectSecretsCore';
import {
  collectEnvironmentSecretEntries,
  redactSecrets,
  resetSecretsRedactMemo,
  secretPlaceholder,
} from '../secretsRedactCore';

/** 创建临时项目目录 */
async function makeTempProject(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'yuna-project-secrets-'));
}

/** 写入 .yuna/secrets.yml */
async function writeConfig(projectDir: string, content: string): Promise<void> {
  await fs.mkdir(path.join(projectDir, '.yuna'), { recursive: true });
  await fs.writeFile(projectSecretsFilePath(projectDir), content, 'utf8');
}

describe('loadProjectSecrets', () => {
  beforeEach(() => {
    resetSecretsRedactMemo();
  });

  it('plain 与 regex 规则均可解析并命中脱敏', async () => {
    const projectDir = await makeTempProject();
    await writeConfig(
      projectDir,
      [
        '- type: plain',
        '  content: sk-project-plain-123456',
        '  friendlyName: acme-key',
        '- type: regex',
        "  content: 'token=[A-Za-z0-9]{6,}'",
        '  flags: v',
        '  mode: replace',
        "  replacement: '[REDACTED]'",
        '  friendlyName: acme-token',
      ].join('\n'),
    );
    const loaded = loadProjectSecrets(projectDir);
    expect(loaded.warnings).toHaveLength(0);
    expect(loaded.entries).toHaveLength(2);
    expect(loaded.entries.some((entry) => entry.value === 'sk-project-plain-123456')).toBe(true);
    expect(loaded.entries.some((entry) => entry.regex !== undefined)).toBe(true);

    const result = redactSecrets(
      'key sk-project-plain-123456 and token=abc123def',
      loaded.entries,
    );
    expect(result.redactedCount).toBe(2);
    expect(result.text).toContain(secretPlaceholder('acme-key'));
    expect(result.text).toContain('[REDACTED]');
    expect(result.text).not.toContain('sk-project-plain-123456');
    await fs.rm(projectDir, { recursive: true, force: true });
  });

  it('项目规则同样接入可逆脱敏器（replace 模式命中）', async () => {
    const projectDir = await makeTempProject();
    await writeConfig(
      projectDir,
      [
        '- type: plain',
        '  content: sk-project-plain-123456',
        '  friendlyName: acme-key',
        '- type: regex',
        "  content: 'token=[A-Za-z0-9]{6,}'",
        '  mode: replace',
        '  friendlyName: acme-token',
      ].join('\n'),
    );
    const loaded = loadProjectSecrets(projectDir);
    const obfuscator = createSecretObfuscator({
      mode: 'replace',
      secrets: loaded.entries,
      key: 'k'.repeat(64),
    });
    const output = obfuscator.transform('key sk-project-plain-123456 token=abc123def');
    expect(output).not.toContain('sk-project-plain-123456');
    expect(output).toContain('[REDACTED:acme-key]');
    expect(output).toContain('[REDACTED:acme-token]');
    await fs.rm(projectDir, { recursive: true, force: true });
  });

  it('regex 缺省 obfuscate 生成占位', async () => {
    const projectDir = await makeTempProject();
    await writeConfig(
      projectDir,
      ['- type: regex', "  content: 'token=[A-Za-z0-9]{6,}'", '  friendlyName: acme-token'].join(
        '\n',
      ),
    );
    const loaded = loadProjectSecrets(projectDir);
    const result = redactSecrets('token=abc123def', loaded.entries);
    expect(result.text).toBe(secretPlaceholder('acme-token'));
    await fs.rm(projectDir, { recursive: true, force: true });
  });

  it('YAML 解析失败安全降级，告警与日志均不含配置内容', async () => {
    const projectDir = await makeTempProject();
    const secret = 'sk-leak-should-not-appear-123';
    await writeConfig(projectDir, `- type: plain\n  content: ${secret}\n  broken: [unclosed\n`);
    const logSpies = [
      jest.spyOn(console, 'log').mockImplementation(() => undefined),
      jest.spyOn(console, 'warn').mockImplementation(() => undefined),
      jest.spyOn(console, 'error').mockImplementation(() => undefined),
    ];
    const loaded = loadProjectSecrets(projectDir);
    expect(loaded.entries).toHaveLength(0);
    expect(loaded.warnings[0]?.code).toBe('parse-error');
    expect(JSON.stringify(loaded)).not.toContain(secret);
    for (const spy of logSpies) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain(secret);
      spy.mockRestore();
    }
    await fs.rm(projectDir, { recursive: true, force: true });
  });

  it('非数组结构降级并跳过短明文', async () => {
    const projectDir = await makeTempProject();
    await writeConfig(projectDir, 'type: plain\ncontent: sk-short\n');
    const shaped = loadProjectSecrets(projectDir);
    expect(shaped.entries).toHaveLength(0);
    expect(shaped.warnings[0]?.code).toBe('invalid-shape');

    await writeConfig(projectDir, ['- type: plain', '  content: short'].join('\n'));
    const shortValue = loadProjectSecrets(projectDir);
    expect(shortValue.entries).toHaveLength(0);
    await fs.rm(projectDir, { recursive: true, force: true });
  });

  it('文件缺失按无条目处理', async () => {
    const projectDir = await makeTempProject();
    const loaded = loadProjectSecrets(projectDir);
    expect(loaded.entries).toHaveLength(0);
    expect(loaded.warnings).toHaveLength(0);
    await fs.rm(projectDir, { recursive: true, force: true });
  });
});

describe('collectEnvironmentSecretEntries 并入项目密钥', () => {
  it('显式 projectDir 时并入 plain 与 regex 条目', async () => {
    const projectDir = await makeTempProject();
    await writeConfig(
      projectDir,
      [
        '- type: plain',
        '  content: sk-project-plain-123456',
        '- type: regex',
        "  content: 'secret=[A-Za-z0-9]{8,}'",
      ].join('\n'),
    );
    const entries = collectEnvironmentSecretEntries(
      { OPENAI_API_KEY: 'sk-env-1234567890abcdef' } as NodeJS.ProcessEnv,
      { projectDir },
    );
    expect(entries.some((entry) => entry.value === 'sk-env-1234567890abcdef')).toBe(true);
    expect(entries.some((entry) => entry.value === 'sk-project-plain-123456')).toBe(true);
    expect(entries.some((entry) => entry.regex !== undefined)).toBe(true);
    await fs.rm(projectDir, { recursive: true, force: true });
  });

  it('projectDir 为 null 时禁用项目加载', () => {
    const entries = collectEnvironmentSecretEntries(
      { OPENAI_API_KEY: 'sk-env-1234567890abcdef' } as NodeJS.ProcessEnv,
      { projectDir: null },
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]?.value).toBe('sk-env-1234567890abcdef');
  });
});
