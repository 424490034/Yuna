/**
 * @jest-environment node
 */
/**
 * cordisSkillsHostBridge 用例：官方 SkillRegistry register 包装的宿主贡献表投影。
 *
 * 语义：官方分层注册保持不变（包装透传），投影仅在插件 ALS 作用域内发生
 * （getScopedPluginId 命中），官方 disposer 与宿主投影同步回收。
 */
import {
  disposeCordisContributions,
  getCordisContributionVersion,
  listCordisContributions,
} from '../cordisContributionRegistry';
import {
  installOfficialSkillsCompat,
  resetOfficialSkillsCompatForTest,
} from '../services/cordisSkillsHostBridge';
import { runInPluginScope } from '../services/cordisServiceHost';

/** 构造可包装的官方 SkillRegistry 夹具（register 计数 + 存活表） */
function makeOfficialService(): {
  /** 服务实例 */
  service: { register: (skill: unknown) => () => void };
  /** 已注册定义列表 */
  registered: unknown[];
} {
  /** 已注册定义列表 */
  const registered: unknown[] = [];
  /** 服务实例 */
  const service = {
    register: (skill: unknown) => {
      registered.push(skill);
      return () => undefined;
    },
  };
  return { service, registered };
}

/** 事件监听夹具（installOfficialSkillsCompat 的 ctx 最小面） */
function makeCtx(): {
  /** 事件表 */
  listeners: Map<string, Array<(name: unknown, value: unknown) => void>>;
  /** 服务表 */
  services: Map<string, unknown>;
  /** ctx 对象 */
  ctx: Record<string, unknown>;
} {
  /** 事件表 */
  const listeners = new Map<string, Array<(name: unknown, value: unknown) => void>>();
  /** 服务表 */
  const services = new Map<string, unknown>();
  /** ctx 对象 */
  const ctx: Record<string, unknown> = {
    on: (event: string, listener: (name: unknown, value: unknown) => void) => {
      const bucket = listeners.get(event) ?? [];
      bucket.push(listener);
      listeners.set(event, bucket);
      return () => undefined;
    },
    get: (name: string) => services.get(name),
  };
  return { listeners, services, ctx };
}

beforeEach(() => {
  resetOfficialSkillsCompatForTest();
  disposeCordisContributions();
});

describe('installOfficialSkillsCompat', () => {
  it('事件捕获后包装 register，插件作用域内注册投影贡献表', () => {
    /** ctx 夹具 */
    const { listeners, services, ctx } = makeCtx();
    installOfficialSkillsCompat(ctx);
    /** 服务夹具 */
    const { service, registered } = makeOfficialService();
    services.set('skills', service);
    // info 官方 provide 触发 internal/service 事件：桥捕获并包装
    for (const listener of listeners.get('internal/service') ?? []) {
      listener('skills', service);
    }
    // info 插件作用域内官方 register：官方注册 + 宿主投影
    const disposer = runInPluginScope('dsh-orb', () =>
      service.register({ name: 'orb-skill', description: 'orb 技能', content: '# orb' }),
    );
    expect(registered).toHaveLength(1);
    const contributions = listCordisContributions().skills;
    expect(contributions.map((item) => item.slug)).toContain('orb-skill');
    const projected = contributions.find((item) => item.slug === 'orb-skill');
    expect(projected?.pluginId).toBe('dsh-orb');
    expect(projected?.name).toBe('orb-skill');
    expect(projected?.content).toBe('# orb');
    // info 链式 disposer：官方注册与宿主投影同步回收
    disposer();
    expect(listCordisContributions().skills.find((item) => item.slug === 'orb-skill')).toBeUndefined();
  });

  it('作用域外的注册不投影（官方根面行不进宿主贡献表）', () => {
    /** ctx 夹具 */
    const { listeners, services, ctx } = makeCtx();
    installOfficialSkillsCompat(ctx);
    /** 服务夹具 */
    const { service, registered } = makeOfficialService();
    services.set('skills', service);
    for (const listener of listeners.get('internal/service') ?? []) {
      listener('skills', service);
    }
    // info 官方根面注册（无 ALS 作用域）：只走官方
    service.register({ name: 'root-skill', description: 'root' });
    expect(registered).toHaveLength(1);
    expect(listCordisContributions().skills.find((item) => item.slug === 'root-skill')).toBeUndefined();
  });

  it('重复捕获同一实例只包装一次；注册表版本号随投影递增', () => {
    /** ctx 夹具 */
    const { listeners, services, ctx } = makeCtx();
    installOfficialSkillsCompat(ctx);
    /** 服务夹具 */
    const { service } = makeOfficialService();
    services.set('skills', service);
    for (const listener of listeners.get('internal/service') ?? []) {
      listener('skills', service);
    }
    // info 重复捕获同一实例不二次包装（WeakSet 幂等）
    for (const listener of listeners.get('internal/service') ?? []) {
      listener('skills', service);
    }
    const versionBefore = getCordisContributionVersion();
    runInPluginScope('dsh-orb', () => service.register({ name: 'dup-skill', description: 'd' }));
    expect(getCordisContributionVersion()).toBe(versionBefore + 1);
    // info 重复注册同名不报错（贡献表 insert 语义幂等覆盖）
    runInPluginScope('dsh-orb', () => service.register({ name: 'dup-skill', description: 'd' }));
    expect(getCordisContributionVersion()).toBeGreaterThan(versionBefore);
  });

  it('服务先于监听存在时立即探测捕获', () => {
    /** ctx 夹具 */
    const { services, ctx } = makeCtx();
    /** 服务夹具 */
    const { service } = makeOfficialService();
    services.set('skills', service);
    // info 先 provide 后安装桥：立即探测路径
    installOfficialSkillsCompat(ctx);
    const disposer = runInPluginScope('dsh-orb', () => service.register({ name: 'early-skill', description: '' }));
    expect(listCordisContributions().skills.find((item) => item.slug === 'early-skill')).toBeDefined();
    disposer();
    expect(listCordisContributions().skills.find((item) => item.slug === 'early-skill')).toBeUndefined();
  });

  it('官方 register 抛错时不投影', () => {
    /** ctx 夹具 */
    const { listeners, services, ctx } = makeCtx();
    installOfficialSkillsCompat(ctx);
    /** 服务实例（register 抛错） */
    const service = {
      register: (_skill: unknown) => {
        throw new Error('normalize failed');
      },
    };
    services.set('skills', service);
    for (const listener of listeners.get('internal/service') ?? []) {
      listener('skills', service);
    }
    expect(() =>
      runInPluginScope('dsh-orb', () => service.register({ name: 'BAD NAME', description: '' })),
    ).toThrow('normalize failed');
    expect(listCordisContributions().skills.find((item) => item.slug === 'BAD NAME')).toBeUndefined();
  });

  it('跨作用域同名技能共享投影并按引用计数回收', () => {
    /** ctx 夹具 */
    const { listeners, services, ctx } = makeCtx();
    installOfficialSkillsCompat(ctx);
    /** 服务夹具 */
    const { service } = makeOfficialService();
    services.set('skills', service);
    for (const listener of listeners.get('internal/service') ?? []) {
      listener('skills', service);
    }
    const first = runInPluginScope('plugin-a', () => service.register({ name: 'shared-skill', description: 'a' }));
    const second = runInPluginScope('plugin-b', () => service.register({ name: 'shared-skill', description: 'b' }));
    expect(listCordisContributions().skills.filter((item) => item.slug === 'shared-skill')).toHaveLength(1);
    first();
    // info 首注册者回收后共享投影仍由次注册者持有
    expect(listCordisContributions().skills.find((item) => item.slug === 'shared-skill')).toBeDefined();
    second();
    expect(listCordisContributions().skills.find((item) => item.slug === 'shared-skill')).toBeUndefined();
  });
});
