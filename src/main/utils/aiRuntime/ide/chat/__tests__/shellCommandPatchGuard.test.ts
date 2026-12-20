/** shell 补丁旁路守卫测试。 */
import { checkCommandSideEffects } from '../shellCommandCore';

describe('shell patch/git apply 旁路守卫', () => {
  it.each([
    'patch -p1 < change.diff',
    'patch.exe target.txt change.diff',
    'git apply change.diff',
    'git -C repo apply --check change.diff',
    'git --no-pager apply --whitespace=nowarn change.diff',
  ])('拒绝改写文件的命令：%s', (command) => {
    expect(checkCommandSideEffects(command)).toContain('默认 edit');
  });

  it.each([
    'git diff --stat',
    'git show --stat HEAD',
    'git log --grep=apply',
    'echo use-patch-safely',
  ])('不误拦普通只读命令：%s', (command) => {
    expect(checkCommandSideEffects(command)).toBeNull();
  });
});