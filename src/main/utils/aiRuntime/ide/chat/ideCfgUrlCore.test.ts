// info cfg:// handler：spec / resolve / write / complete / promptDoc
import { registerSetting, clearSettingsForTests } from '../settings/settingsRegistryCore';
import { clearSessionSettingsForTests } from '../settings/sessionOverridesCore';
import { IdeCfgUrlHandler } from './ideCfgUrlCore';
import type { InternalUrl } from './ideUrlRouterTypes';

// info 构造 InternalUrl（cfg 非标准 scheme，host 会被 URL 小写化，故依赖 rawHref）
function makeUrl(href: string): InternalUrl {
  const raw = href.slice('cfg://'.length);
  const base = new URL(`cfg://${raw || 'root'}`);
  return Object.assign(base, { rawHref: href, rawHost: raw }) as InternalUrl;
}

// info 每个用例前清空注册表与会话设置
beforeEach(() => {
  clearSettingsForTests();
  clearSessionSettingsForTests();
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
    expect(resource.content).toContain('agent.xdevTools');
    expect(resource.contentType).toBe('text/plain');
  });

  it('resolve 单条含 value/type/default/source', async () => {
    registerSetting({ id: 'agent.xdevTools', type: 'boolean', default: true });
    const handler = new IdeCfgUrlHandler();
    const resource = await handler.resolve(makeUrl('cfg://agent.xdevTools'));
    expect(resource.content).toContain('agent.xdevTools: true');
    expect(resource.content).toContain('source: default');
  });

  it('write 命名空间抛错', async () => {
    registerSetting({ id: 'agent.xdevTools', type: 'boolean', default: true });
    const handler = new IdeCfgUrlHandler();
    await expect(handler.write(makeUrl('cfg://agent'), 'true')).rejects.toThrow(/single setting/);
  });

  it('complete 返回全量设置项（点分转斜杠）', async () => {
    registerSetting({ id: 'agent.xdevTools', type: 'boolean', default: true, description: '开关' });
    const handler = new IdeCfgUrlHandler();
    const items = await handler.complete();
    expect(items).toEqual([{ value: 'agent/xdevTools', description: '开关' }]);
  });

  it('promptDoc 仅 settingsApproval 真时返回', () => {
    const handler = new IdeCfgUrlHandler();
    const host = { skillUriAccess: false, ruleCount: 0, securityEnabled: false, settingsApproval: true };
    expect(handler.promptDoc(host)).toBeTruthy();
    expect(handler.promptDoc({ ...host, settingsApproval: false })).toBeUndefined();
  });
});
