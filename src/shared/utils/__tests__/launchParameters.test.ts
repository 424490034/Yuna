// info 启动副指令安全校验测试（白名单边界：快捷 flag 可用、shell 元字符/中文拒绝）

import { SAFE_LAUNCH_PARAMETERS, isSafeLaunchParameters } from '../launchParameters';

describe('isSafeLaunchParameters', () => {
  it('空串视为未配置，返回 true', () => {
    expect(isSafeLaunchParameters('')).toBe(true);
  });

  it('常见快捷指令通过白名单', () => {
    expect(isSafeLaunchParameters('--auto')).toBe(true);
    expect(isSafeLaunchParameters('--dangerously-skip-permissions')).toBe(true);
    expect(isSafeLaunchParameters('-p ok')).toBe(true);
    expect(isSafeLaunchParameters('--model gemini-2.5-pro')).toBe(true);
    expect(isSafeLaunchParameters('--print -o /tmp/out.txt')).toBe(true);
  });

  it('shell 元字符与注入串被拒绝', () => {
    expect(isSafeLaunchParameters('--print; rm -rf /')).toBe(false);
    expect(isSafeLaunchParameters('$(id)')).toBe(false);
    expect(isSafeLaunchParameters('a & b')).toBe(false);
    expect(isSafeLaunchParameters('a | b')).toBe(false);
    expect(isSafeLaunchParameters('`whoami`')).toBe(false);
    expect(isSafeLaunchParameters('line\nbreak')).toBe(false);
  });

  it('引号与非 ASCII（中文）被拒绝', () => {
    expect(isSafeLaunchParameters('--prompt "hello"')).toBe(false);
    expect(isSafeLaunchParameters("it's")).toBe(false);
    expect(isSafeLaunchParameters('写个函数')).toBe(false);
  });
});

describe('SAFE_LAUNCH_PARAMETERS', () => {
  it('正则直接匹配语义与包装函数一致（非空串）', () => {
    expect(SAFE_LAUNCH_PARAMETERS.test('--auto')).toBe(true);
    expect(SAFE_LAUNCH_PARAMETERS.test('')).toBe(false);
  });
});
