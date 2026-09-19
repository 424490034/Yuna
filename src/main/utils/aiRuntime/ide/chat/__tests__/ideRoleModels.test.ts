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
  });

  describe('normalizeRoleModels', () => {
    it('剥除空白并只保留三个合法角色键', () => {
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
  });
});
