// info cfg:// handler：spec / resolve / write / complete / promptDoc / details
import * as fs from 'node:fs';
import * as path from 'node:path';

import { registerSetting, clearSettingsForTests, lookupSetting } from '../settings/settingsRegistryCore';
import { clearSessionSettingsForTests, getSessionSettings } from '../settings/sessionOverridesCore';
import { getBuiltinPrompt, scanBuiltinPromptCatalogFromDir } from '../prompts/builtinPromptCatalog';
import { IdeCfgUrlHandler } from './ideCfgUrlCore';
import { resetCfgApprovalForTests, setCfgApprovalHost } from './ideCfgApprovalCore';
import type { InternalUrl, ResolveContext, WriteContext } from './ideUrlRouterTypes';

/** 仓库内真实提示词资源根（md 资产一致性比对数据源） */
function repoPromptsRoot(): string {
  let dir = __dirname;
  for (let i = 0; i < 8; i += 1) {
    const candidate = path.join(dir, 'resources', 'builtin-prompts');
    if (fs.existsSync(candidate)) return candidate;
    dir = path.dirname(dir);
  }
  throw new Error('builtin-prompts 资源根未定位到');
}

// info 构造 InternalUrl（cfg 非标准 scheme，host 会被 URL 小写化，故依赖 rawHref）
function makeUrl(href: string): InternalUrl {
  const raw = href.slice('cfg://'.length);
  const base = new URL(`cfg://${raw || 'root'}`);
  return Object.assign(base, { rawHref: href, rawHost: raw }) as InternalUrl;
}

// info 构造读上下文（按 threadId 隔离会话设置）
function makeResolveContext(threadId = 't1'): ResolveContext {
  return { session: { threadId } } as ResolveContext;
}

// info 构造写上下文（默认可审批）
function makeWriteContext(threadId = 't1', extra: Partial<WriteContext> = {}): WriteContext {
  return { session: { threadId }, settingsApproval: true, ...extra };
}

// info 每个用例前清空注册表、会话设置与审批状态
beforeEach(() => {
  clearSettingsForTests();
  clearSessionSettingsForTests();
  resetCfgApprovalForTests();
});

describe('IdeCfgUrlHandler', () => {
  it('spec 为虚拟只读 + handler verbatim 写', () => {
    const handler = new IdeCfgUrlHandler();
    expect(handler.scheme).toBe('cfg');
    expect(handler.spec.backing).toBe('virtual');
    expect(handler.spec.selectors).toBe('lines');
    expect(handler.spec.immutable).toBe(true);
    expect(handler.spec.write).toMatchObject({ via: 'handler', payload: 'verbatim', scope: 'workspace' });
  });

  it('resolve 空段返回全树', async () => {
    registerSetting({ id: 'agent.xdevTools', type: 'boolean', default: true });
    const handler = new IdeCfgUrlHandler();
    const resource = await handler.resolve(makeUrl('cfg://'));
    expect(resource.content).toContain('agent:');
    expect(resource.content).toContain('xdevTools: true');
    expect(resource.contentType).toBe('text/plain');
  });

  it('resolve 单条含 value/type/default/source', async () => {
    registerSetting({ id: 'agent.xdevTools', type: 'boolean', default: true });
    const handler = new IdeCfgUrlHandler();
    const resource = await handler.resolve(makeUrl('cfg://agent.xdevTools'));
    expect(resource.content).toContain('agent.xdevTools: true');
    expect(resource.content).toContain('source: default');
  });

  it('resolve 凭证走调用点护栏并脱敏（不执行命令值）', async () => {
    registerSetting({ id: 'a.apiKey', type: 'string', default: '', credential: true });
    const handle = lookupSetting('a.apiKey');
    if (!handle) throw new Error('missing');
    getSessionSettings('t1').override(handle, '!op read item');
    const handler = new IdeCfgUrlHandler();
    const resource = await handler.resolve(makeUrl('cfg://a.apiKey'), makeResolveContext('t1'));
    expect(resource.content).toContain('a.apiKey: <redacted>');
  });

  it('resolve 返回 details.cfg（path/count/modified 深比较）', async () => {
    registerSetting({ id: 'agent.a', type: 'record', default: { b: 2, a: 1 } });
    registerSetting({ id: 'agent.c', type: 'boolean', default: false });
    const handler = new IdeCfgUrlHandler();
    // info 会话覆盖键序不同但结构相等 → 深比较不计入 modified
    const recordHandle = lookupSetting('agent.a');
    if (!recordHandle) throw new Error('missing');
    getSessionSettings('t1').override(recordHandle, { a: 1, b: 2 });
    const tree = await handler.resolve(makeUrl('cfg://agent'), makeResolveContext('t1'));
    expect(tree.details?.cfg).toEqual({ path: 'agent', count: 2, modified: 0 });
    const leaf = await handler.resolve(makeUrl('cfg://agent.c'), makeResolveContext('t1'));
    expect(leaf.details?.cfg).toEqual({ path: 'agent.c', count: 1, modified: 0 });
  });

  it('resolve 树输出中间命名空间头行', async () => {
    registerSetting({ id: 'agent.d.e', type: 'boolean', default: true });
    const handler = new IdeCfgUrlHandler();
    const resource = await handler.resolve(makeUrl('cfg://agent'));
    expect(resource.content).toContain('d:\n  e: true');
  });

  it('write 命名空间抛错', async () => {
    registerSetting({ id: 'agent.xdevTools', type: 'boolean', default: true });
    const handler = new IdeCfgUrlHandler();
    await expect(handler.write(makeUrl('cfg://agent'), 'true')).rejects.toThrow(/single setting/);
  });

  it('write 无调用会话 fail-closed 抛错', async () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false });
    const handler = new IdeCfgUrlHandler();
    await expect(handler.write(makeUrl('cfg://a/flag'), 'true', { settingsApproval: true } as WriteContext)).rejects.toThrow(
      /requires a calling session/,
    );
  });

  it('write 批准后返回 details.cfg 且非错误', async () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false });
    setCfgApprovalHost({ approve: async () => 'once', applied: () => undefined });
    const handler = new IdeCfgUrlHandler();
    const result = await handler.write(makeUrl('cfg://a/flag'), 'true', makeWriteContext());
    expect(result?.isError).toBeFalsy();
    expect(result?.details?.cfg).toEqual({
      path: 'a.flag',
      save: false,
      previous: 'false',
      value: 'true',
      outcome: 'applied',
    });
    expect(result?.content[0]).toMatchObject({ type: 'text' });
  });

  it('write 拒绝为非错误 declined 结果（NEVER-retry 文案）', async () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false });
    setCfgApprovalHost({ approve: async () => 'deny', applied: () => undefined });
    const handler = new IdeCfgUrlHandler();
    const result = await handler.write(makeUrl('cfg://a/flag'), 'true', makeWriteContext());
    expect(result?.isError).toBeFalsy();
    expect(result?.details?.cfg?.outcome).toBe('declined');
    const text = result?.content[0];
    expect(text && 'text' in text ? text.text : '').toMatch(/NEVER retry unless the user asks/);
  });

  it('/save 清除旧会话 override，保存值不被遮蔽（bug 修复）', async () => {
    registerSetting({ id: 'a.flag', type: 'boolean', default: false });
    const handle = lookupSetting('a.flag');
    if (!handle) throw new Error('missing');
    // info 先写 session 覆盖 true，再 /save 落 false
    getSessionSettings('t1').override(handle, true);
    setCfgApprovalHost({ approve: async () => 'once', applied: () => undefined });
    const handler = new IdeCfgUrlHandler();
    const result = await handler.write(makeUrl('cfg://a/flag/save'), 'false', makeWriteContext());
    expect(result?.details?.cfg).toMatchObject({ path: 'a.flag', save: true, outcome: 'applied' });
    // info 旧 runtime override 已清除：生效值为刚保存的全局值
    expect(getSessionSettings('t1').get(handle)).toBe(false);
    expect(getSessionSettings('t1').getLayerSnapshot().runtime).not.toHaveProperty('a.flag');
  });

  it('complete 返回全量设置项（点分转斜杠）', async () => {
    registerSetting({ id: 'agent.xdevTools', type: 'boolean', default: true, description: '开关' });
    const handler = new IdeCfgUrlHandler();
    const items = await handler.complete();
    expect(items).toEqual([{ value: 'agent/xdevTools', description: '开关' }]);
  });

  it('promptDoc 仅 settingsApproval 真时返回且覆盖 /save 与遮蔽告知用法', () => {
    const handler = new IdeCfgUrlHandler();
    const host = { skillUriAccess: false, ruleCount: 0, securityEnabled: false, settingsApproval: true };
    const doc = handler.promptDoc(host);
    expect(doc).toBeTruthy();
    expect(doc).toContain('/save');
    expect(doc).toContain('遮蔽');
    expect(handler.promptDoc({ ...host, settingsApproval: false })).toBeUndefined();
  });

  it('promptDoc 内置 fallback 文案与 urlscheme/url-cfg.md 正文逐字一致', () => {
    // info 模块常量在加载期按 fallback 求值（本文件此前未扫描目录），
    // info 扫描仓库目录后与 md defaultText 逐字比对，兜住 md 改文案未同步的回归
    scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
    const md = getBuiltinPrompt('url.cfg');
    expect(md).not.toBeNull();
    const handler = new IdeCfgUrlHandler();
    const host = { skillUriAccess: false, ruleCount: 0, securityEnabled: false, settingsApproval: true };
    expect(handler.promptDoc(host)).toBe(md?.defaultText);
  });
});
