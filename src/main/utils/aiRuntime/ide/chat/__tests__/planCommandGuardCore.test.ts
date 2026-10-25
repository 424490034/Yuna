/** 计划命令守卫 */
import { commandTouchesGuardedPath } from '../planCommandGuardCore';

describe('计划命令写保护', () => {
  const roots = ['D:/repo/.yuna/plans'];

  it('命中绝对路径与反斜杠写法', () => {
    expect(commandTouchesGuardedPath('code D:/repo/.yuna/plans/a.md', roots)).toBe(true);
    expect(commandTouchesGuardedPath('echo x > D:\\repo\\.yuna\\plans\\a.md', roots)).toBe(true);
  });

  it('普通命令与空输入不拦截', () => {
    expect(commandTouchesGuardedPath('pnpm test', roots)).toBe(false);
    expect(commandTouchesGuardedPath('', roots)).toBe(false);
    expect(commandTouchesGuardedPath('pnpm test', [])).toBe(false);
  });
});
