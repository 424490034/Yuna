/** index.tsx 编译冒烟：import 即触发 ts-jest 全链路类型/语法校验（无行为断言） */

// info 资源表使用 import.meta.glob（Jest 无法解析），mock 后仅验证编译与依赖链闭合
jest.mock('../consts/animations', () => ({
  getAnimationUrl: jest.fn(() => 'blob:mock-url'),
  shouldMirror: jest.fn(() => false),
  ANIMATION_GROUPS: {},
  PET_PHRASES: {},
  pickPhrase: jest.fn(() => ''),
}));

describe('WhalePet 组件编译冒烟', () => {
  it('模块可解析导入（类型与引用完整性）', () => {
    // info 动态 import 不执行渲染（WhalePet 依赖 electron 桥），仅验证编译与依赖链闭合
    return import('../index').then((mod) => {
      expect(typeof mod.WhalePet).toBe('function');
    });
  });
});
