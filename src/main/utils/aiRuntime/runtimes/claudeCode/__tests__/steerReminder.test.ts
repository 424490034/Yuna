/**
 * @jest-environment node
 */
// info steerReminder 工具函数单元测试
// info 测试 wrapSteerReminder / createSteerContextMessage / isSteerReminder

jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { wrapSteerReminder, createSteerContextMessage, isSteerReminder } from '../steerReminder';

// info AC-01: wrapSteerReminder 基本功能
describe('wrapSteerReminder', () => {
  // info 测试用例 1: 正常输入被包装为 steer_reminder 格式
  it('正常输入被包装为 steer_reminder 格式', () => {
    const result = wrapSteerReminder('继续分析代码');
    expect(result).toContain('<steer_reminder>');
    expect(result).toContain('继续分析代码');
    expect(result).toContain('</steer_reminder>');
  });

  // info 测试用例 2: 空字符串返回空字符串
  it('空字符串返回空字符串', () => {
    const result = wrapSteerReminder('');
    expect(result).toBe('');
  });

  // info 测试用例 3: null/undefined 返回空字符串
  it('null/undefined 返回空字符串', () => {
    const result = wrapSteerReminder(null as unknown as string);
    expect(result).toBe('');
  });

  // info 测试用例 4: 包含 <user_input> 标签的输入被正确包装
  it('包含特殊字符的输入被正确包装', () => {
    const result = wrapSteerReminder('分析 <test> 项目');
    expect(result).toContain('<user_input>');
    expect(result).toContain('分析 <test> 项目');
  });

  // info 测试用例 5: 输出包含完整的 steer_reminder 结构
  it('输出包含完整的 steer_reminder 结构', () => {
    const result = wrapSteerReminder('测试输入');
    // info 应包含模板标题、说明和用户输入三部分
    expect(result).toContain('steer_reminder');
    expect(result).toContain('用户在当前轮次中提供了新的输入');
    expect(result).toContain('这不是新的对话轮次');
    expect(result).toContain('测试输入');
  });
});

// info AC-02: createSteerContextMessage 基本功能
describe('createSteerContextMessage', () => {
  // info 测试用例 1: 返回包含工具名称和用户输入的消息
  it('返回包含工具名称和用户输入的消息', () => {
    const result = createSteerContextMessage('Bash', '执行 ls 命令');
    expect(result).toContain('Bash');
    expect(result).toContain('执行 ls 命令');
  });

  // info 测试用例 2: 长输入被截断至 200 字符并添加 ...
  it('长输入被截断至 200 字符', () => {
    const longInput = 'x'.repeat(500);
    const result = createSteerContextMessage('Read', longInput);
    expect(result.length).toBeLessThan(400); // info 工具名 + 截断输入 + 说明
    expect(result).toContain('...');
  });

  // info 测试用例 3: 空输入返回简短消息
  it('空输入返回简短消息', () => {
    const result = createSteerContextMessage('Bash', '');
    expect(result).toBeDefined();
    expect(result.length).toBeGreaterThan(0);
  });

  // info 测试用例 4: 不同工具名称生成不同消息
  it('不同工具名称生成不同消息', () => {
    const result1 = createSteerContextMessage('Bash', 'test');
    const result2 = createSteerContextMessage('Read', 'test');
    // info 两个结果应不同（包含不同工具名称）
    expect(result1).not.toBe(result2);
  });
});

// info AC-03: isSteerReminder 检测功能
describe('isSteerReminder', () => {
  // info 测试用例 1: 检测包含 steer_reminder 标签的文本
  it('检测包含 steer_reminder 标签的文本', () => {
    const text = '<steer_reminder>继续分析</steer_reminder>';
    expect(isSteerReminder(text)).toBe(true);
  });

  // info 测试用例 2: 不包含 steer_reminder 标签的文本返回 false
  it('不包含标签的文本返回 false', () => {
    expect(isSteerReminder('普通用户输入')).toBe(false);
  });

  // info 测试用例 3: 空字符串返回 false
  it('空字符串返回 false', () => {
    expect(isSteerReminder('')).toBe(false);
  });

  // info 测试用例 4: 大小写敏感检测
  it('大小写敏感检测', () => {
    expect(isSteerReminder('<STEER_REMINDER>test</STEER_REMINDER>')).toBe(false);
    expect(isSteerReminder('<steer_reminder>test</steer_reminder>')).toBe(true);
  });
});