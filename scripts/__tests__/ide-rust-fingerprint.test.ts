import { computeFingerprint, resolveBuildBackend, resolveBazelTarget } from '../ide-rust/fingerprint';

describe('ide rust fingerprint', () => {
  it('is deterministic and changes with input', () => {
    const base = { platform: 'win32', arch: 'x64', profile: 'local', files: [{ path: 'a.rs', content: 'a' }] };
    expect(computeFingerprint(base)).toBe(computeFingerprint(base));
    expect(computeFingerprint(base)).not.toBe(
      computeFingerprint({ ...base, files: [{ path: 'a.rs', content: 'b' }] }),
    );
  });

  it('selects backends by platform', () => {
    expect(resolveBuildBackend('win32')).toBe('cargo-napi');
    expect(resolveBuildBackend('linux')).toBe('bazel');
    expect(resolveBuildBackend('darwin')).toBe('bazel');
  });

  it('maps current platform to bazel target', () => {
    expect(resolveBazelTarget('win32', 'x64', false)).toBe('win32-x64');
    expect(resolveBazelTarget('linux', 'x64', true)).toBe('linux-musl-x64');
    expect(resolveBazelTarget('darwin', 'arm64', false)).toBe('darwin-arm64');
  });
});
