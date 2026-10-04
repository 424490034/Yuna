// info DeepSeek Harness（DSH 0.2.0）配置写盘/回滚/凭据迁移单元测试
// info 覆盖 web profile patch 事务写入、凭据嵌套布局、route 所有权保护与回滚语义

import crypto from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parse } from 'yaml';

import {
  createDeepSeekHarnessDirectIdentity,
  resolveDeepSeekHarnessEndpoint,
  rollbackDeepSeekHarnessConfig,
  writeDeepSeekHarnessConfig,
  type DeepSeekHarnessPluginInjection,
  type DeepSeekHarnessProjection,
} from '../config';

// info web profile patch 文件相对路径（与 config.ts 写盘布局一致）
const PROFILE_PATCH_REL = path.join('profiles', 'web', 'cordis.patch.yml');

// info 解析后的 patch entry（id/name/config 行格式）
interface PatchEntry {
  id: string;
  name?: string;
  config?: Record<string, unknown>;
}

// info 从 patch 文本解析 entry 序列（类型化视图）
function parsePatch(text: string): PatchEntry[] {
  return parse(text) as PatchEntry[];
}

// info 注入 patch 写入失败（事务写阶段抛错，回滚阶段放行）
// info jest.mock 工厂先于模块体执行，注入标志经 globalThis + 内联常量传递（避免闭包 TDZ）

// info 包装 node:fs/promises 的 rename：仅在待重命名目标为 profile patch 且注入标志开启时抛错
jest.mock('node:fs/promises', () => {
  const actual = jest.requireActual('node:fs/promises');
  const nodePath = jest.requireActual('node:path');
  const flag = 'DeepSeekHarnessConfigTestFailPatchRename';
  return {
    ...actual,
    rename: (source: unknown, target: unknown, ...rest: unknown[]): Promise<void> => {
      const inject = (globalThis as Record<string, unknown>)[flag] === true;
      if (inject && nodePath.basename(String(target)) === 'cordis.patch.yml') {
        (globalThis as Record<string, unknown>)[flag] = false;
        return Promise.reject(new Error('injected patch write failure'));
      }
      return actual.rename(source, target, ...rest);
    },
  };
});

// info 测试体侧开启注入的标志名（与工厂内联一致）
const failPatchRenameFlag = 'DeepSeekHarnessConfigTestFailPatchRename';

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
    agentPreset: 'ptc',
    ...partial,
  };
}

describe('DeepSeek Harness config transaction', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'deepseek-harness-config-'));
    // info 预创建 profiles/web 目录：测试用例直接向 patch 路径写入前置内容
    await mkdir(path.join(dir, 'profiles', 'web'), { recursive: true });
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

  it('写入 web profile patch：路由、默认模型与预设 registry（保留注释与无关条目）', async () => {
    const identity = createDeepSeekHarnessDirectIdentity('anthropic', 'anthropic-messages');
    await writeFile(path.join(dir, '.credentials.yaml'), '# credentials note\nOTHER_KEY: keep\n', { mode: 0o600 });
    await writeFile(
      path.join(dir, PROFILE_PATCH_REL),
      `# patch note\n- id: llm-pi-ai\n  name: '@deepseek-ai/dsh-llm-pi-ai'\n  config:\n    providers:\n      foreign-route:\n        apiKeyEnv: FOREIGN_KEY\n`,
      { mode: 0o600 },
    );

    await writeDeepSeekHarnessConfig(dir, projection());

    const credentialsText = await readFile(path.join(dir, '.credentials.yaml'), 'utf8');
    const patchText = await readFile(path.join(dir, PROFILE_PATCH_REL), 'utf8');
    const patch = parsePatch(patchText);
    const llmEntry = patch.find((item) => item.id === 'llm-pi-ai');
    expect(credentialsText).toContain('# credentials note');
    expect(credentialsText).toContain('OTHER_KEY: keep');
    expect(patchText).toContain('# patch note');
    expect(llmEntry).toBeDefined();
    if (!llmEntry) return;
    expect(llmEntry.name).toBe('@deepseek-ai/dsh-llm-pi-ai');
    const providers = llmEntry.config?.providers as Record<string, Record<string, unknown>>;
    expect(providers['foreign-route']).toEqual({ apiKeyEnv: 'FOREIGN_KEY' });
    const routeProvider = providers[identity.route];
    expect(routeProvider).toMatchObject({
      apiKeyEnv: identity.credentialRef,
      displayName: 'Yuan Platform: Anthropic',
      api: 'anthropic-messages',
      baseURL: 'https://api.anthropic.com',
    });
    expect(routeProvider.headers).toBeUndefined();
    const models = routeProvider.models as Array<{ id: string; input?: string[] }>;
    expect(models).toEqual([
      { id: 'claude-sonnet', name: 'Claude Sonnet', input: ['text'] },
    ]);

    const modelEntry = patch.find((item) => item.id === 'agent-default-model');
    expect(modelEntry?.config).toEqual({ provider: identity.route, model: 'claude-sonnet' });
    const registryEntry = patch.find((item) => item.id === 'agent-preset-registry');
    expect(registryEntry?.config).toEqual({ default: 'ptc', selectedDefault: 'ptc' });
  });

  it('在既有受管路由上追加新模型而不破坏旧模型', async () => {
    const identity = createDeepSeekHarnessDirectIdentity('anthropic', 'anthropic-messages');
    await writeFile(
      path.join(dir, PROFILE_PATCH_REL),
      `- id: llm-pi-ai
  name: '@deepseek-ai/dsh-llm-pi-ai'
  config:
    providers:
      ${identity.route}:
        apiKeyEnv: ${identity.credentialRef}
        models:
          - id: old-model
            name: Old model
            contextWindow: 128000
`,
      { mode: 0o600 },
    );

    await writeDeepSeekHarnessConfig(dir, projection());

    const patch = parsePatch(await readFile(path.join(dir, PROFILE_PATCH_REL), 'utf8'));
    const llmEntry = patch.find((item) => item.id === 'llm-pi-ai');
    expect(llmEntry).toBeDefined();
    if (!llmEntry) return;
    const providers = llmEntry.config?.providers as Record<
      string,
      Record<string, unknown>
    >;
    const models = providers[identity.route].models as Array<Record<string, unknown>>;
    expect(models.map((item) => item.id)).toEqual(['old-model', 'claude-sonnet']);
    // 新模型按投影写入 id/name/input=['text']；旧模型的用户自配字段（contextWindow）不受影响
    expect(models[1]).toEqual({
      id: 'claude-sonnet',
      name: 'Claude Sonnet',
      input: ['text'],
    });
    expect(models[0].contextWindow).toBe(128000);
  });

  it('patch 缺失或为空时创建包含全部受管条目的合法序列', async () => {
    const identity = createDeepSeekHarnessDirectIdentity('anthropic', 'anthropic-messages');
    const nestedDir = path.join(dir, 'fresh');
    await writeDeepSeekHarnessConfig(nestedDir, projection());

    const patch = parsePatch(await readFile(path.join(nestedDir, PROFILE_PATCH_REL), 'utf8'));
    const entryIds = patch.map((item) => item.id);
    expect(entryIds).toEqual(['llm-pi-ai', 'agent-default-model', 'agent-preset-registry']);
    const providers = patch[0]?.config?.providers as Record<string, unknown>;
    expect(Object.keys(providers)).toEqual([identity.route]);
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

  it('将受管凭据嵌套到 refs 并移除 DSH 拒绝的顶层 key', async () => {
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

  it('保持平铺布局（旧版 DSH 自动迁移），含名为 version 的凭据', async () => {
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

  it('inherit 预设时保持既有 agent-preset-registry 条目不变', async () => {
    const original = "- id: agent-preset-registry\n  config:\n    default: custom-preset\n    selectedDefault: custom-preset\n";
    await writeFile(path.join(dir, PROFILE_PATCH_REL), original, { mode: 0o600 });

    await writeDeepSeekHarnessConfig(dir, projection({ agentPreset: 'inherit' }));

    const patch = parsePatch(await readFile(path.join(dir, PROFILE_PATCH_REL), 'utf8'));
    const registryEntry = patch.find((item) => item.id === 'agent-preset-registry');
    expect(registryEntry?.config).toEqual({ default: 'custom-preset', selectedDefault: 'custom-preset' });
  });

  it('创建私有配置文件（Windows 跳过权限断言）', async () => {
    const configDir = path.join(dir, 'perm');
    await writeDeepSeekHarnessConfig(configDir, projection());
    if (process.platform === 'win32') return;

    expect((await stat(path.join(configDir, 'profiles', 'web'))).mode & 0o777).toBe(0o700);
    expect((await stat(path.join(configDir, '.credentials.yaml'))).mode & 0o777).toBe(0o600);
    expect((await stat(path.join(configDir, PROFILE_PATCH_REL))).mode & 0o777).toBe(0o600);
  });

  it('拒绝覆盖缺少本应用凭据标记的确定性 route', async () => {
    const identity = createDeepSeekHarnessDirectIdentity('anthropic', 'anthropic-messages');
    const original = `- id: llm-pi-ai\n  config:\n    providers:\n      ${identity.route}:\n        apiKeyEnv: USER_OWNED_KEY\n`;
    await writeFile(path.join(dir, PROFILE_PATCH_REL), original, { mode: 0o600 });

    await expect(writeDeepSeekHarnessConfig(dir, projection())).rejects.toThrow('is not owned by Yuan Platform');
    expect(await readFile(path.join(dir, PROFILE_PATCH_REL), 'utf8')).toBe(original);
  });

  it('非序列格式的 patch 文件保持原样不覆盖', async () => {
    const original = 'managed_by_user: true\n';
    await writeFile(path.join(dir, PROFILE_PATCH_REL), original, { mode: 0o600 });

    await writeDeepSeekHarnessConfig(dir, projection());

    expect(await readFile(path.join(dir, PROFILE_PATCH_REL), 'utf8')).toBe(original);
  });

  it('YAML 诊断不暴露已有凭据内容', async () => {
    await writeFile(path.join(dir, '.credentials.yaml'), 'BROKEN: "sk-existing-secret\n', { mode: 0o600 });

    const write = writeDeepSeekHarnessConfig(dir, projection());
    await expect(write).rejects.toThrow('Invalid DeepSeek Harness YAML');
    await expect(write).rejects.not.toThrow('sk-existing-secret');
  });

  it('patch 写失败时回滚凭据文件', async () => {
    const credentialsPath = path.join(dir, '.credentials.yaml');
    const patchPath = path.join(dir, PROFILE_PATCH_REL);
    await writeFile(credentialsPath, 'ORIGINAL_KEY: original\n', { mode: 0o600 });
    await writeFile(patchPath, '[]\n', { mode: 0o600 });

    (globalThis as Record<string, unknown>)[failPatchRenameFlag] = true;

    await expect(writeDeepSeekHarnessConfig(dir, projection())).rejects.toThrow('injected patch write failure');
    expect(await readFile(credentialsPath, 'utf8')).toBe('ORIGINAL_KEY: original\n');
    expect(await readFile(patchPath, 'utf8')).toBe('[]\n');
  });

  it('仅当两文件仍与其写入字节一致时才回滚已完成的写入', async () => {
    const patchPath = path.join(dir, PROFILE_PATCH_REL);
    const receipt = await writeDeepSeekHarnessConfig(dir, projection());
    expect(await rollbackDeepSeekHarnessConfig(receipt)).toBe(true);
    await expect(readFile(patchPath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });

    const concurrentReceipt = await writeDeepSeekHarnessConfig(dir, projection());
    await writeFile(patchPath, `${concurrentReceipt.settings.written}# user edit\n`, { mode: 0o600 });
    expect(await rollbackDeepSeekHarnessConfig(concurrentReceipt)).toBe(false);
    expect(await readFile(patchPath, 'utf8')).toContain('# user edit');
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

  describe('插件互通注入（web profile patch insert）', () => {
    // info patch 顶层行宽松视图（受管 id 行与 insert 包装行混合）
    type LooseEntry = { id?: string; name?: string; insert?: Array<Record<string, unknown>> };

    // info 从 patch 顶层行提取 insert 块内的条目
    function insertItemsOf(patch: LooseEntry[]): Array<Record<string, unknown>> {
      return patch.flatMap((item) => item.insert ?? []);
    }

    it('注入技能目录与受信插件：insert 新实例行且不触碰既有行', async () => {
      const injection: DeepSeekHarnessPluginInjection = {
        skillDirs: ['C:\\mirror\\skills-a'],
        trustedPlugins: [{ id: 'echo', fileUrl: 'file:///C:/plugins/echo.mjs' }],
      };
      await writeDeepSeekHarnessConfig(dir, projection(), injection);

      const patch = parsePatch(await readFile(path.join(dir, PROFILE_PATCH_REL), 'utf8')) as LooseEntry[];
      // info 受管行（llm-pi-ai/model/preset）与 insert 行共存
      expect(patch.some((item) => item.id === 'llm-pi-ai')).toBe(true);
      const inserts = insertItemsOf(patch);
      const skillEntry = inserts.find((item) => item.id === 'skill-filesystem-yuna');
      expect(skillEntry).toBeDefined();
      if (!skillEntry) return;
      expect(skillEntry.name).toBe('@deepseek-ai/dsh-skill-filesystem');
      const skillConfig = skillEntry.config as Record<string, unknown> | undefined;
      expect(skillConfig?.providerName).toBe('filesystem-yuna');
      expect(skillConfig?.customSkillDirs).toEqual(['C:\\mirror\\skills-a']);
      const pluginEntry = inserts.find((item) => item.id === 'yuna-dsh-echo');
      expect(pluginEntry).toBeDefined();
      expect(pluginEntry?.name).toBe('file:///C:/plugins/echo.mjs');
    });

    it('幂等：重复写入不产生重复注入行，注入物变化时全量重建', async () => {
      const first: DeepSeekHarnessPluginInjection = {
        skillDirs: ['C:\\mirror\\skills-a'],
        trustedPlugins: [{ id: 'echo', fileUrl: 'file:///C:/plugins/echo.mjs' }],
      };
      await writeDeepSeekHarnessConfig(dir, projection(), first);
      const second: DeepSeekHarnessPluginInjection = {
        skillDirs: [],
        trustedPlugins: [{ id: 'echo', fileUrl: 'file:///C:/plugins/echo-v2.mjs' }],
      };
      await writeDeepSeekHarnessConfig(dir, projection(), second);

      const patch = parsePatch(await readFile(path.join(dir, PROFILE_PATCH_REL), 'utf8')) as LooseEntry[];
      const inserts = insertItemsOf(patch);
      // info 技能目录清空 → 技能行回收；插件 fileUrl 更新且无重复
      expect(inserts.filter((item) => item.id === 'skill-filesystem-yuna')).toHaveLength(0);
      expect(inserts.filter((item) => item.id === 'yuna-dsh-echo')).toHaveLength(1);
      expect(inserts.find((item) => item.id === 'yuna-dsh-echo')?.name).toBe('file:///C:/plugins/echo-v2.mjs');
    });

    it('注入为空时清退本应用遗留注入行（保留用户自有行）', async () => {
      const legacy = [
        '- insert:',
        '    - id: skill-filesystem-yuna',
        "      name: '@deepseek-ai/dsh-skill-filesystem'",
        '- insert:',
        '    - id: yuna-dsh-stale',
        "      name: 'file:///C:/stale.mjs'",
        '- insert:',
        '    - id: user-own-plugin',
        "      name: 'file:///C:/user.mjs'",
        '',
      ].join('\n');
      await writeFile(path.join(dir, PROFILE_PATCH_REL), legacy, { mode: 0o600 });

      await writeDeepSeekHarnessConfig(dir, projection());

      const patch = parsePatch(await readFile(path.join(dir, PROFILE_PATCH_REL), 'utf8')) as LooseEntry[];
      const inserts = insertItemsOf(patch);
      expect(inserts.some((item) => item.id === 'skill-filesystem-yuna')).toBe(false);
      expect(inserts.some((item) => item.id === 'yuna-dsh-stale')).toBe(false);
      // info 用户自有 insert 行不被回收
      expect(inserts.some((item) => item.id === 'user-own-plugin')).toBe(true);
    });
  });
});
