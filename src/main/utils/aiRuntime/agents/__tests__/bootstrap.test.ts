// info Bootstrap 引导独立模块单元测试
// info 覆盖 BOOTSTRAP_INSTRUCTIONS/SOUL_CONTENT_THRESHOLD 常量 + shouldRunBootstrap 决策矩阵

import {
  BOOTSTRAP_INSTRUCTIONS,
  SOUL_CONTENT_THRESHOLD,
  shouldRunBootstrap,
  type BootstrapState,
} from '../bootstrap';

// info 测试组：常量导出
describe('bootstrap - 常量导出', () => {
  // info 测试用例：BOOTSTRAP_INSTRUCTIONS 非空字符串
  it('BOOTSTRAP_INSTRUCTIONS 为非空字符串', () => {
    // info 断言常量是字符串且非空
    expect(typeof BOOTSTRAP_INSTRUCTIONS).toBe('string');
    expect(BOOTSTRAP_INSTRUCTIONS.length).toBeGreaterThan(0);
  });

  // info 测试用例：BOOTSTRAP_INSTRUCTIONS 包含关键段落
  it('BOOTSTRAP_INSTRUCTIONS 包含首次启动引导关键段落', () => {
    // info 断言关键文本存在
    expect(BOOTSTRAP_INSTRUCTIONS).toContain('首次启动引导');
    expect(BOOTSTRAP_INSTRUCTIONS).toContain('自我介绍');
    expect(BOOTSTRAP_INSTRUCTIONS).toContain('明确角色');
    expect(BOOTSTRAP_INSTRUCTIONS).toContain('固化身份');
  });

  // info 测试用例：SOUL_CONTENT_THRESHOLD 等于 50
  it('SOUL_CONTENT_THRESHOLD 常量为 50', () => {
    // info 断言常量值
    expect(SOUL_CONTENT_THRESHOLD).toBe(50);
  });
});

// info 测试组：shouldRunBootstrap 决策矩阵
describe('bootstrap - shouldRunBootstrap 决策矩阵', () => {
  // info 测试用例：bootstrap_completed === true 时跳过
  it('bootstrap_completed === true 时返回 false', () => {
    // info 断言已完成场景跳过引导
    const state: BootstrapState = { bootstrap_completed: true };
    expect(shouldRunBootstrap(state, false)).toBe(false);
  });

  // info 测试用例：bootstrap_completed === true 时即使有用户指令也跳过
  it('bootstrap_completed === true 且 hasUserInstructions=true 时仍返回 false', () => {
    // info 断言已完成优先级高于其他判断
    const state: BootstrapState = { bootstrap_completed: true };
    expect(shouldRunBootstrap(state, true)).toBe(false);
  });

  // info 测试用例：bootstrap_completed === false 时强制运行
  it('bootstrap_completed === false 时返回 true（显式重置）', () => {
    // info 断言显式重置场景运行引导
    const state: BootstrapState = { bootstrap_completed: false };
    expect(shouldRunBootstrap(state, false)).toBe(true);
  });

  // info 测试用例：bootstrap_completed === false 时即使有用户指令也运行
  it('bootstrap_completed === false 且 hasUserInstructions=true 时仍返回 true', () => {
    // info 断言显式重置覆盖指令跳过逻辑
    const state: BootstrapState = { bootstrap_completed: false };
    expect(shouldRunBootstrap(state, true)).toBe(true);
  });

  // info 测试用例：未传入 state 且无用户指令时默认运行
  it('state=undefined 且 hasUserInstructions=false 时返回 true（首次启动）', () => {
    // info 断言默认场景运行引导
    expect(shouldRunBootstrap(undefined, false)).toBe(true);
  });

  // info 测试用例：未传入 state 但已有用户指令时跳过
  it('state=undefined 且 hasUserInstructions=true 时返回 false', () => {
    // info 断言已有用户指令跳过引导
    expect(shouldRunBootstrap(undefined, true)).toBe(false);
  });

  // info 测试用例：bootstrap_completed 为 undefined 时回退到指令判断
  it('bootstrap_completed=undefined 且 hasUserInstructions=false 时返回 true', () => {
    // info 断言 undefined 不视为已完成
    const state: BootstrapState = {};
    expect(shouldRunBootstrap(state, false)).toBe(true);
  });

  // info 测试用例：bootstrap_completed 为 undefined 时已有用户指令则跳过
  it('bootstrap_completed=undefined 且 hasUserInstructions=true 时返回 false', () => {
    // info 断言 undefined + 已有指令时跳过
    const state: BootstrapState = {};
    expect(shouldRunBootstrap(state, true)).toBe(false);
  });
});
