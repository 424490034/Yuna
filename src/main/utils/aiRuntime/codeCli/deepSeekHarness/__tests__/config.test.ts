// info DeepSeek Harness（DSH）配置写盘/回滚/凭据迁移单元测试
// info 同步自 cherry-studio 的 config.test.ts，按 yuan 的简化模型投影与 YUAN 前缀适配

import crypto from 'node:crypto';
import { mkdtemp, readFile, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parse } from 'yaml';

import {
  createDeepSeekHarnessDirectIdentity,
  resolveDeepSeekHarnessEndpoint,
  rollbackDeepSeekHarnessConfig,
  writeDeepSeekHarnessConfig,
  type DeepSeekHarnessProjection,
} from '../config';

// info 注入 settings.yaml 首次 rename 失败（事务写阶段抛错，回滚阶段放行）
// info jest.mock 工厂先于模块体执行，注入标志经 globalThis + 内联常量传递（避免闭包 TDZ）

// info 包装 node:fs/promises 的 rename：仅在待重命名目标为 settings.yaml 且注入标志开启时抛错
jest.mock('node:fs/promises', () => {
  const actual = jest.requireActual('node:fs/promises');
  const nodePath = jest.requireActual('node:path');
  const flag = 'DeepSeekHarnessConfigTestFailSettingsRename';
  return {
    ...actual,
    rename: (source: unknown, target: unknown, ...rest: unknown[]): Promise<void> => {
      const inject = (globalThis as Record<string, unknown>)[flag] === true;
      if (inject && nodePath.basename(String(target)) === 'settings.yaml') {
        (globalThis as Record<string, unknown>)[flag] = false;
        return Promise.reject(new Error('injected settings write failure'));
      }
      return actual.rename(source, target, ...rest);
    },
  };
});

// info 测试体侧开启注入的标志名（与工厂内联一致）
const failSettingsRenameFlag = 'DeepSeekHarnessConfigTestFailSettingsRename';

// info 预期 direct 身份：sha256(providerId\0protocol) 前 12 位 hex
function expectedIdentity(providerId: string, protocol: string): { route: string; credentialRef: string } {
  const hash = crypto.createHash('sha256').update(`${providerId}\0${protocol}`).digest('hex').slice(0, 12);
  return {
    route: `yuan-codemate-${hash}`,
    credentialRef: `YUAN_CODEMATE_${hash.toUpperCase()}_API_KEY`,
  };
}

// info 构造写盘投影（model 为简化投影 { id, name? }）
function projection(partial: Partial<DeepSeekHarnessProjection> = {}): DeepSeekHarnessProjection {
  return {
    ...createDeepSeekHarnessDirectIdentity('anthropic', 'anthropic-messages'),
    credentialValue: 'sk-sensitive',
    displayName: 'Yuan Platform: Anthropic',
    protocol: 'anthropic-messages',
    baseUrl: 'https://api.anthropic.com',
    model: { id: 'claude-sonnet', name: 'Claude Sonnet' },
    modelId: 'claude-sonnet',
    agentPreset: 'code',
    ...partial,
  };
}

describe('DeepSeek Harness config transaction', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'deepseek-harness-config-'));
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  it('从 provider + protocol 派生稳定的 route 与凭据标记', () => {
    const expected = expectedIdentity('anthropic', 'anthropic-messages');
    expect(createDeepSeekHarnessDirectIdentity('anthropic', 'anthropic-messages')).toEqual(expected);
    expect(expected.route).toMatch(/^yuan-codemate-[a-f0-9]{12}$/);
    expect(expected.credentialRef).toMatch(/^YUAN_CODEMATE_[A-F0-9]{12}_API_KEY$/);
  });

  it('解析缺氧端点：anthropic-messages 剥离 /vN，其余协议追加 /v1', () => {
    expect(
      resolveDeepSeekHarnessEndpoint(
        { apiProtocol: 'anthropic-messages', baseUrl: 'https://api.anthropic.com/v1/' },
        'anthropic',
      ),
    ).toEqual({ protocol: 'anthropic-messages', baseUrl: 'https://api.anthropic.com' });

    expect(
      resolveDeepSeekHarnessEndpoint({ apiProtocol: 'openai-responses', baseUrl: 'https://proxy.example/' }, 'x'),
    ).toEqual({ protocol: 'openai-responses', baseUrl: 'https://proxy.example/v1' });

    expect(
      resolveDeepSeekHarnessEndpoint({ apiProtocol: 'openai-completions', baseUrl: 'https://proxy.example/v1' }, 'x'),
    ).toEqual({ protocol: 'openai-completions', baseUrl: 'https://proxy.example/v1' });
  });

  it('缺省协议为 openai-completions，缺 baseUrl 抛错', () => {
    expect(
      resolveDeepSeekHarnessEndpoint({ baseUrl: 'https://proxy.example' }, 'x'),
    ).toEqual({ protocol: 'openai-completions', baseUrl: 'https://proxy.example/v1' });

    expect(() => resolveDeepSeekHarnessEndpoint({ apiProtocol: 'openai-responses' }, 'x')).toThrow(
      'Provider x has no API host configured for DeepSeek Harness',
    );
  });

  it('保留注释、无关路由与旧受管模型，同时选择新默认模型', async () => {
    const identity = createDeepSeekHarnessDirectIdentity('anthropic', 'anthropic-messages');
    await writeFile(path.join(dir, '.credentials.yaml'), '# credentials note\nOTHER_KEY: keep\n', { mode: 0o600 });
    await writeFile(
      path.join(dir, 'settings.yaml'),
      `# settings note\nunrelated:\n  keep: true\nllm-pi-ai:\n  providers:\n    foreign-route:\n      apiKeyEnv: FOREIGN_KEY\n    ${identity.route}:\n      apiKeyEnv: ${identity.credentialRef}\n      headers:\n        Authorization: Bearer old-secret\n      models:\n        - id: old-model\n          name: Old model\nagent-default-model:\n  provider: old\n  model: old-model\n  reasoningEffort: high\n`,
      { mode: 0o600 },
    );

    await writeDeepSeekHarnessConfig(dir, projection());

    const credentialsText = await readFile(path.join(dir, '.credentials.yaml'), 'utf8');
    const settingsText = await readFile(path.join(dir, 'settings.yaml'), 'utf8');
    const settings = parse(settingsText) as Record<string, unknown>;
    const providers = (settings['llm-pi-ai'] as Record<string, unknown>).providers as Record<
      string,
      Record<string, unknown>
    >;
    const routeProvider = providers[identity.route];
    expect(credentialsText).toContain('# credentials note');
    expect(credentialsText).toContain('OTHER_KEY: keep');
    expect(settingsText).toContain('# settings note');
    expect(settings.unrelated).toEqual({ keep: true });
    expect(providers['foreign-route']).toEqual({ apiKeyEnv: 'FOREIGN_KEY' });
    expect(routeProvider.headers).toBeUndefined();
    const models = routeProvider.models as Array<{ id: string }>;
    expect(models.map((item) => item.id)).toEqual(['old-model', 'claude-sonnet']);
    // yuan 无完整模型元数据：新模型仅写 id/name/input=['text']
    expect(models[1]).toEqual({
      id: 'claude-sonnet',
      name: 'Claude Sonnet',
      input: ['text'],
    });
    expect(settings['agent-default-model']).toEqual({ provider: identity.route, model: 'claude-sonnet' });
    expect(settings['agent-presets']).toEqual({ default: 'code' });
  });

  it('保留兄弟凭据条目，不校验其名称或取值', async () => {
    const identity = createDeepSeekHarnessDirectIdentity('anthropic', 'anthropic-messages');
    await writeFile(path.join(dir, '.credentials.yaml'), 'external-key: value\ncount: 5\n', { mode: 0o600 });

    await writeDeepSeekHarnessConfig(dir, projection());

    expect(parse(await readFile(path.join(dir, '.credentials.yaml'), 'utf8'))).toEqual({
      'external-key': 'value',
      count: 5,
      [identity.credentialRef]: 'sk-sensitive',
    });
  });

  it('将受管凭据嵌套到 refs 并移除 DSH 0.1.1 拒绝的顶层 key', async () => {
    const identity = createDeepSeekHarnessDirectIdentity('anthropic', 'anthropic-messages');
    await writeFile(
      path.join(dir, '.credentials.yaml'),
      `version: 1\nrefs:\n  OTHER_KEY: keep\n${identity.credentialRef}: sk-stale\n`,
      { mode: 0o600 },
    );

    await writeDeepSeekHarnessConfig(dir, projection());

    expect(parse(await readFile(path.join(dir, '.credentials.yaml'), 'utf8'))).toEqual({
      version: 1,
      refs: { OTHER_KEY: 'keep', [identity.credentialRef]: 'sk-sensitive' },
    });
  });

  it('在 version:1 文档中清理所有遗留顶层受管 key，同时保留用户 key', async () => {
    const identity = createDeepSeekHarnessDirectIdentity('anthropic', 'anthropic-messages');
    const staleHex = 'YUAN_CODEMATE_AAAAAAAAAAAA_API_KEY';
    const staleGateway = 'YUAN_CODEMATE_GATEWAY_API_KEY';
    await writeFile(
      path.join(dir, '.credentials.yaml'),
      `version: 1\nrefs:\n  OTHER_KEY: keep\n${staleHex}: sk-stale-a\n${staleGateway}: sk-stale-b\nDEEPSEEK_API_KEY: sk-user\n`,
      { mode: 0o600 },
    );

    await writeDeepSeekHarnessConfig(dir, projection());

    expect(parse(await readFile(path.join(dir, '.credentials.yaml'), 'utf8'))).toEqual({
      version: 1,
      refs: { OTHER_KEY: 'keep', [identity.credentialRef]: 'sk-sensitive' },
      DEEPSEEK_API_KEY: 'sk-user',
    });
  });

  it('保持平铺布局（0.1.1 之前的 DSH 可读），含名为 version 的凭据', async () => {
    const identity = createDeepSeekHarnessDirectIdentity('anthropic', 'anthropic-messages');

    await writeDeepSeekHarnessConfig(dir, projection());
    expect(parse(await readFile(path.join(dir, '.credentials.yaml'), 'utf8'))).toEqual({
      [identity.credentialRef]: 'sk-sensitive',
    });

    await writeFile(path.join(dir, '.credentials.yaml'), 'version: sk-legacy\n', { mode: 0o600 });
    await writeDeepSeekHarnessConfig(dir, projection());
    expect(parse(await readFile(path.join(dir, '.credentials.yaml'), 'utf8'))).toEqual({
      version: 'sk-legacy',
      [identity.credentialRef]: 'sk-sensitive',
    });
  });

  it('拒绝非法的受管凭据引用', async () => {
    await expect(
      writeDeepSeekHarnessConfig(dir, projection({ credentialRef: 'invalid-reference' })),
    ).rejects.toThrow('DeepSeek Harness credential reference "invalid-reference" is invalid');
  });

  it('inherit 预设时保持 DSH 共享预设不变', async () => {
    await writeFile(path.join(dir, 'settings.yaml'), 'agent-presets:\n  # chosen in DSH\n  default: custom-preset\n', {
      mode: 0o600,
    });

    await writeDeepSeekHarnessConfig(dir, projection({ agentPreset: 'inherit' }));

    const settingsText = await readFile(path.join(dir, 'settings.yaml'), 'utf8');
    expect(settingsText).toContain('# chosen in DSH');
    expect((parse(settingsText) as Record<string, unknown>)['agent-presets']).toEqual({ default: 'custom-preset' });
  });

  it('创建私有配置文件（Windows 跳过权限断言）', async () => {
    const configDir = path.join(dir, 'fresh');
    await writeDeepSeekHarnessConfig(configDir, projection());
    if (process.platform === 'win32') return;

    expect((await stat(configDir)).mode & 0o777).toBe(0o700);
    expect((await stat(path.join(configDir, '.credentials.yaml'))).mode & 0o777).toBe(0o600);
    expect((await stat(path.join(configDir, 'settings.yaml'))).mode & 0o777).toBe(0o600);
  });

  it('拒绝覆盖缺少本应用凭据标记的确定性 route', async () => {
    const identity = createDeepSeekHarnessDirectIdentity('anthropic', 'anthropic-messages');
    const original = `llm-pi-ai:\n  providers:\n    ${identity.route}:\n      apiKeyEnv: USER_OWNED_KEY\n`;
    await writeFile(path.join(dir, 'settings.yaml'), original, { mode: 0o600 });

    await expect(writeDeepSeekHarnessConfig(dir, projection())).rejects.toThrow('is not owned by Yuan Platform');
    expect(await readFile(path.join(dir, 'settings.yaml'), 'utf8')).toBe(original);
  });

  it('YAML 诊断不暴露已有凭据内容', async () => {
    await writeFile(path.join(dir, '.credentials.yaml'), 'BROKEN: "sk-existing-secret\n', { mode: 0o600 });

    const write = writeDeepSeekHarnessConfig(dir, projection());
    await expect(write).rejects.toThrow('Invalid DeepSeek Harness YAML');
    await expect(write).rejects.not.toThrow('sk-existing-secret');
  });

  it('settings 写失败时回滚凭据文件', async () => {
    const credentialsPath = path.join(dir, '.credentials.yaml');
    const settingsPath = path.join(dir, 'settings.yaml');
    await writeFile(credentialsPath, 'ORIGINAL_KEY: original\n', { mode: 0o600 });
    await writeFile(settingsPath, 'unrelated: original\n', { mode: 0o600 });

    (globalThis as Record<string, unknown>)[failSettingsRenameFlag] = true;

    await expect(writeDeepSeekHarnessConfig(dir, projection())).rejects.toThrow('injected settings write failure');
    expect(await readFile(credentialsPath, 'utf8')).toBe('ORIGINAL_KEY: original\n');
    expect(await readFile(settingsPath, 'utf8')).toBe('unrelated: original\n');
  });

  it('仅当两文件仍与其写入字节一致时才回滚已完成的写入', async () => {
    const settingsPath = path.join(dir, 'settings.yaml');
    const receipt = await writeDeepSeekHarnessConfig(dir, projection());
    expect(await rollbackDeepSeekHarnessConfig(receipt)).toBe(true);
    await expect(readFile(settingsPath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });

    const concurrentReceipt = await writeDeepSeekHarnessConfig(dir, projection());
    await writeFile(settingsPath, `${concurrentReceipt.settings.written}# user edit\n`, { mode: 0o600 });
    expect(await rollbackDeepSeekHarnessConfig(concurrentReceipt)).toBe(false);
    expect(await readFile(settingsPath, 'utf8')).toContain('# user edit');
  });

  it('等待兄弟锁而不删除它', async () => {
    const lockPath = path.join(dir, '.credentials.yaml.lock');
    await writeFile(lockPath, 'external owner', { mode: 0o600 });

    const pendingWrite = writeDeepSeekHarnessConfig(dir, projection());
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(await readFile(lockPath, 'utf8')).toBe('external owner');
    await unlink(lockPath);
    await expect(pendingWrite).resolves.toBeDefined();
  });

  it('所有者进程退出后回收受管锁', async () => {
    const lockPath = path.join(dir, '.credentials.yaml.lock');
    await writeFile(lockPath, JSON.stringify({ version: 1, pid: 424242, token: 'orphaned-owner' }), { mode: 0o600 });
    const killSpy = jest
      .spyOn(process, 'kill')
      .mockImplementation(((pid: number, signal?: NodeJS.Signals | number) => {
        if (pid === 424242 && signal === 0) {
          throw Object.assign(new Error('process not found'), { code: 'ESRCH' });
        }
        return true;
      }) as typeof process.kill);

    await expect(writeDeepSeekHarnessConfig(dir, projection())).resolves.toBeDefined();
    await expect(readFile(lockPath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    expect(killSpy).toHaveBeenCalledWith(424242, 0);
  });
});