/**
 * @jest-environment node
 */
// info skills 适配器测试：注册可见 / rank 冲突裁决 / 重名告警 / catalog 截断 / 卸载回收。
import {
  createCordisSkillsService,
  disposeCordisSkills,
  findCordisSkill,
  listCordisSkills,
  SKILL_RANK,
} from '../cordisSkillsAdapter';
import { disposeCordisContributions, listCordisContributions } from '../../cordisContributionRegistry';

afterEach(() => {
  disposeCordisContributions();
  disposeCordisSkills('demo');
  disposeCordisSkills('other');
});

describe('cordisSkillsAdapter', () => {
  it('注册后可从本插件视图与全局视图读取', () => {
    const service = createCordisSkillsService('demo') as {
      register: (def: unknown) => () => void;
      list: () => unknown[];
      get: (slug: string) => unknown;
    };
    service.register({ name: 'Todo-Helper', title: '待办助手', description: 'd', content: '# c' });
    expect(service.list()).toHaveLength(1);
    expect(service.get('todo-helper')).toBeDefined();
    expect(findCordisSkill('todo-helper')).toBeDefined();
  });

  it('同层重名时先注册者生效，后注册者作为备位，测试卸载后不丢失能力', () => {
    const first = createCordisSkillsService('demo') as {
      register: (def: unknown) => () => void;
    };
    const second = createCordisSkillsService('other') as {
      register: (def: unknown) => () => void;
    };
    const offFirst = first.register({ name: 'dup', description: 'first' });
    second.register({ name: 'dup', description: 'second' });
    // info 同层同 rank：声明顺序在前者生效
    expect(findCordisSkill('dup')?.description).toBe('first');
    // info 生效者卸载后不足位候选自动接管（能力不丢失）
    offFirst();
    expect(findCordisSkill('dup')?.description).toBe('second');
  });

  it('低 rank（更优先）可覆盖高 rank 技能', () => {
    const bundled = createCordisSkillsService('demo') as { register: (def: unknown) => () => void };
    const runtime = createCordisSkillsService('other') as { register: (def: unknown) => () => void };
    bundled.register({ name: 'ranked', description: 'bundled', rank: SKILL_RANK.BUNDLED });
    runtime.register({ name: 'ranked', description: 'runtime', rank: SKILL_RANK.RUNTIME });
    expect(findCordisSkill('ranked')?.description).toBe('runtime');
    expect(listCordisSkills()[0].description).toBe('runtime');
  });

  it('catalog 描述超长时截断到 500 字符', () => {
    const service = createCordisSkillsService('demo') as { register: (def: unknown) => () => void };
    service.register({ name: 'long-desc', description: 'a'.repeat(900) });
    const contributed = listCordisContributions().skills.find((skill) => skill.slug === 'long-desc');
    expect(contributed?.description.length).toBeLessThanOrEqual(500);
  });

  it('空 slug 注册抛错', () => {
    const service = createCordisSkillsService('demo') as { register: (def: unknown) => () => void };
    expect(() => service.register({ name: '   ', description: 'x' })).toThrow(/invalid cordis skill name/);
  });

  it('provider 注册多条技能，dispose 全部回收', async () => {
    const service = createCordisSkillsService('demo') as {
      registerProvider: (fn: () => Promise<unknown[]>) => () => void;
    };
    const off = service.registerProvider(async () => [
      { name: 'from-provider-1', description: 'a' },
      { name: 'from-provider-2', description: 'b' },
    ]);
    // info provider 异步注册，等待微任务队列排空
    await Promise.resolve();
    await Promise.resolve();
    expect(findCordisSkill('from-provider-1')).toBeDefined();
    expect(findCordisSkill('from-provider-2')).toBeDefined();
    off();
    expect(findCordisSkill('from-provider-1')).toBeUndefined();
  });

  it('卸载插件后其技能全部移除', () => {
    const service = createCordisSkillsService('demo') as { register: (def: unknown) => () => void };
    service.register({ name: 'owned-skill', description: 'x' });
    disposeCordisSkills('demo');
    expect(findCordisSkill('owned-skill')).toBeUndefined();
  });
});
