// info 辅助角色模型解析单测：显式配置优先 / 未配置兜底 undefined / 归一化清洗
import {
  normalizeRoleModels,
  resolveIdeRoleModelId,
} from '../ideRoleModels';

describe('ideRoleModels', () => {
  describe('resolveIdeRoleModelId', () => {
    it('显式配置的角色返回模型条目 id', () => {
      expect(
        resolveIdeRoleModelId({ roleModels: { title: 'model-cheap' } }, 'title'),
      ).toBe('model-cheap');
    });

    it('未配置的角色返回 undefined（消费点走主模型链兜底）', () => {
      expect(resolveIdeRoleModelId({ roleModels: {} }, 'title')).toBeUndefined();
      expect(resolveIdeRoleModelId({}, 'memory')).toBeUndefined();
      expect(resolveIdeRoleModelId(undefined, 'summary')).toBeUndefined();
    });

    it('空白字符串视为未配置', () => {
      expect(
        resolveIdeRoleModelId({ roleModels: { title: '   ' } }, 'title'),
      ).toBeUndefined();
    });

    it('各角色解析互不影响', () => {
      const snapshot = { roleModels: { title: 'a', memory: 'b', summary: 'c' } };
      expect(resolveIdeRoleModelId(snapshot, 'title')).toBe('a');
      expect(resolveIdeRoleModelId(snapshot, 'memory')).toBe('b');
      expect(resolveIdeRoleModelId(snapshot, 'summary')).toBe('c');
    });

    it('advisor 角色可解析', () => {
      expect(resolveIdeRoleModelId({ roleModels: { advisor: 'm-adv' } }, 'advisor')).toBe('m-adv');
    });

    it('vision 角色可解析', () => {
      expect(resolveIdeRoleModelId({ roleModels: { vision: 'm-vision' } }, 'vision')).toBe('m-vision');
    });

    it('translate 角色可解析', () => {
      expect(resolveIdeRoleModelId({ roleModels: { translate: 'm-translate' } }, 'translate')).toBe(
        'm-translate',
      );
    });
  });

  describe('normalizeRoleModels', () => {
    it('剥除空白并只保留合法角色键', () => {
      expect(
        normalizeRoleModels({
          title: '  model-a  ',
          memory: 'model-b',
          summary: '',
          unknown: 'x',
        }),
      ).toEqual({ title: 'model-a', memory: 'model-b' });
    });

    it('非对象输入返回空对象', () => {
      expect(normalizeRoleModels(null)).toEqual({});
      expect(normalizeRoleModels('x')).toEqual({});
      expect(normalizeRoleModels(undefined)).toEqual({});
    });

    it('非字符串值丢弃', () => {
      expect(normalizeRoleModels({ title: 123, memory: {} })).toEqual({});
    });

    it('保留 advisor 合法键（剥空白）', () => {
      expect(normalizeRoleModels({ advisor: '  m-adv  ' })).toEqual({ advisor: 'm-adv' });
    });

    it('保留 vision 合法键（剥空白）', () => {
      expect(normalizeRoleModels({ vision: '  m-vision  ' })).toEqual({ vision: 'm-vision' });
    });

    it('保留 translate 合法键（剥空白）', () => {
      expect(normalizeRoleModels({ translate: '  m-translate  ' })).toEqual({
        translate: 'm-translate',
      });
    });

    it('translate 配置可经归一化后解析', () => {
      const normalized = normalizeRoleModels({ translate: ' m1 ' });
      expect(normalized.translate).toBe('m1');
      expect(resolveIdeRoleModelId({ roleModels: normalized }, 'translate')).toBe('m1');
    });

    it('非法角色键仍被丢弃（translate 回归）', () => {
      expect(normalizeRoleModels({ translate: 'm1', unknown: 'x' })).toEqual({ translate: 'm1' });
    });

    it('plan role normalizes and resolves', () => {
      const normalized = normalizeRoleModels({ plan: ' m-plan ', unknown: 'x' });
      expect(normalized).toEqual({ plan: 'm-plan' });
      expect(resolveIdeRoleModelId({ roleModels: normalized }, 'plan')).toBe('m-plan');
    });

    it('missing plan role falls back to main model', () => {
      expect(resolveIdeRoleModelId({ roleModels: {} }, 'plan')).toBeUndefined();
    });

    it('plugin role normalizes and resolves（外部插件专用模型）', () => {
      const normalized = normalizeRoleModels({ plugin: ' m-plugin ', unknown: 'x' });
      expect(normalized).toEqual({ plugin: 'm-plugin' });
      expect(resolveIdeRoleModelId({ roleModels: normalized }, 'plugin')).toBe('m-plugin');
    });

    it('missing plugin role falls back（未配置跟随默认账号）', () => {
      expect(resolveIdeRoleModelId({ roleModels: {} }, 'plugin')).toBeUndefined();
    });
  });
});
