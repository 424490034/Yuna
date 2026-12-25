/**
 * @jest-environment node
 */
// info 服务目录测试：分级事实表、已提供登记、插件缺口诊断。
import {
  diagnosePluginServiceGaps,
  diagnosePluginServices,
  isClientUiServiceKey,
  isServiceProvided,
  listDeclaredProvidedServiceKeys,
  listServiceCatalog,
  resetServiceCatalog,
  setProvidedServiceKeys,
} from '../cordisServiceCatalog';

afterEach(() => {
  resetServiceCatalog();
});

describe('cordisServiceCatalog', () => {
  it('未登记时任何服务都视为未提供', () => {
    expect(isServiceProvided('tools')).toBe(false);
    expect(listServiceCatalog().every((entry) => entry.provided === false)).toBe(true);
  });

  it('宿主无条件挂载的服务键必须进入声明集（冷启动 preflight 兜底依据）', () => {
    // info 回归：webServer / agentDefaultModel 已随官方包无条件挂载，
    // 冷启动时 preflight 以声明集兜底判定，漏登记会误判「未提供」阻断插件激活
    const declared = listDeclaredProvidedServiceKeys();
    expect(declared).toContain('webServer');
    expect(declared).toContain('agentDefaultModel');
  });

  it('官方基础行提供的会话数据服务进入 L1 声明集；sessionPanelActivities 归入客户端键', () => {
    const declared = listDeclaredProvidedServiceKeys();
    for (const key of ['sessionProjectionCache', 'sessionData', 'sessionDataPersisted', 'sessionStore']) {
      expect(declared).toContain(key);
    }
    expect(isClientUiServiceKey('sessionPanelActivities')).toBe(true);
    expect(listServiceCatalog().some((entry) => entry.key === 'sessionPanelActivities')).toBe(false);
    // info 官方 web 注册表服务行启用：web 进入 L1 声明集（工具与默认 provider 仍禁用）
    expect(declared).toContain('web');
  });

  it('登记后目录正确反映已提供状态', () => {
    setProvidedServiceKeys(['tools', 'fs']);
    const catalog = listServiceCatalog();
    const tools = catalog.find((entry) => entry.key === 'tools');
    const fs = catalog.find((entry) => entry.key === 'fs');
    const agents = catalog.find((entry) => entry.key === 'agents');
    expect(tools?.provided).toBe(true);
    expect(fs?.provided).toBe(true);
    expect(agents?.provided).toBe(false);
  });

  it('目录含分级与实现来源（L1 必须有 providedBy）', () => {
    const catalog = listServiceCatalog();
    const l1 = catalog.filter((entry) => entry.level === 'L1');
    expect(l1.length).toBeGreaterThan(0);
    expect(l1.every((entry) => entry.providedBy.length > 0)).toBe(true);
    // info L3 为显式缺失：不得出现在已提供集合中
    const l3 = catalog.filter((entry) => entry.level === 'L3');
    expect(l3.length).toBeGreaterThan(0);
    expect(l3.every((entry) => entry.provided === false)).toBe(true);
    // info L3 需标注官方提供包，便于诊断「缺的是哪个实现」
    expect(l3.every((entry) => entry.providedBy.length > 0)).toBe(true);
    // info 目录键全局唯一（主表与补充表不得重复）
    const keys = catalog.map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('官方工具插件依赖的七个服务键均在目录中且为 L1', () => {
    const catalog = listServiceCatalog();
    const required = [
      'tools',
      'sessionProjections',
      'systemPrompt',
      'fs',
      'shell',
      'shellEnv',
      'jobs',
      'agents',
      'goals',
    ];
    for (const key of required) {
      const entry = catalog.find((item) => item.key === key);
      expect(entry).toBeDefined();
      expect(entry?.level).toBe('L1');
    }
  });

  it('诊断单插件缺口：只列出未提供的依赖', () => {
    setProvidedServiceKeys(['tools', 'skills']);
    expect(diagnosePluginServices('p1', ['tools', 'skills', 'agents'])).toEqual({
      pluginId: 'p1',
      missingServices: ['agents'],
      notApplicableServices: [],
    });
    expect(diagnosePluginServices('p2', ['tools'])).toEqual({
      pluginId: 'p2',
      missingServices: [],
      notApplicableServices: [],
    });
  });

  it('客户端 UI 键单独归入不适用，不进缺失', () => {
    setProvidedServiceKeys(['tools']);
    expect(diagnosePluginServices('p3', ['tools', 'slots', 'theme', 'mcpManager'])).toEqual({
      pluginId: 'p3',
      missingServices: ['mcpManager'],
      notApplicableServices: ['slots', 'theme'],
    });
  });

  it('批量诊断只返回有真实缺口的插件', () => {
    setProvidedServiceKeys(['tools', 'sessionProjections']);
    const gaps = diagnosePluginServiceGaps([
      { pluginId: 'ok', inject: ['tools', 'sessionProjections'] },
      { pluginId: 'need-llm', inject: ['tools', 'llm'] },
      // info 仅缺客户端键：属不适用，不算缺口
      { pluginId: 'client-only', inject: ['tools', 'slots'] },
    ]);
    expect(gaps).toEqual([
      { pluginId: 'need-llm', missingServices: ['llm'], notApplicableServices: [] },
    ]);
  });

  it('复位后恢复为全部未提供', () => {
    setProvidedServiceKeys(['tools']);
    expect(isServiceProvided('tools')).toBe(true);
    resetServiceCatalog();
    expect(isServiceProvided('tools')).toBe(false);
  });

  it('冒号与旧点号服务键互通，remote 客户端键同时兼容两种写法', () => {
    setProvidedServiceKeys(['connection:authentication', 'remote:pluginManager']);
    expect(isServiceProvided('connection.authentication')).toBe(true);
    expect(isServiceProvided('connection:authentication')).toBe(true);
    expect(isServiceProvided('remote.pluginManager')).toBe(true);
    expect(isClientUiServiceKey('remote.pluginManager')).toBe(true);
    expect(isClientUiServiceKey('remote:pluginManager')).toBe(true);
    expect(diagnosePluginServices('legacy', ['connection.authentication'])).toEqual({
      pluginId: 'legacy',
      missingServices: [],
      notApplicableServices: [],
    });
  });
});
