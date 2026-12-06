import { findBazelOutput, resolveOutputTarget } from '../ide-rust/bazel';

describe('ide rust bazel output', () => {
  it('finds the addon path', () => {
    const output = 'bazel-bin/natives-linux-x64/yuna_natives.linux-x64.node\n';
    expect(findBazelOutput(output, 'linux-x64')).toBe('bazel-bin/natives-linux-x64/yuna_natives.linux-x64.node');
  });

  it('returns null when missing', () => {
    expect(findBazelOutput('other', 'linux-x64')).toBeNull();
  });

  it('normalizes a musl target to the plain linux output name', () => {
    expect(resolveOutputTarget('linux-musl-x64')).toBe('linux-x64');
  });

  it('finds a musl addon stored under the plain linux file name', () => {
    const output = 'bazel-bin/natives-linux-musl-x64/yuna_natives.linux-x64.node';
    expect(findBazelOutput(output, 'linux-x64')).toBe(output);
  });
});
