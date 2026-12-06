import {
  decideToolchainProvision,
  hasPinnedRustToolchain,
  parseRustToolchains,
  resolveBazeliskAsset,
  resolveBazeliskDownloadUrl,
  PINNED_BAZELISK_VERSION,
  PINNED_RUST_CHANNEL,
  resolveToolchainPlan,
} from '../ide-rust/toolchain';

describe('ide rust toolchain plan', () => {
  it('does not install bazel on windows', () => {
    expect(resolveToolchainPlan('win32', false, false)).toEqual({
      rustup: true,
      bazelisk: false,
      vsBuildTools: true,
    });
  });

  it('installs bazelisk on linux and macos', () => {
    expect(resolveToolchainPlan('linux', true, false)).toEqual({
      rustup: false,
      bazelisk: true,
      vsBuildTools: false,
    });
  });
});

describe('ide rust toolchain provisioning decision', () => {
  it('parses rustup toolchain list into channel names', () => {
    const output = [
      'stable-x86_64-pc-windows-msvc (active, default)',
      `${PINNED_RUST_CHANNEL}-x86_64-pc-windows-msvc`,
      '',
    ].join('\n');
    expect(parseRustToolchains(output)).toEqual([
      'stable-x86_64-pc-windows-msvc',
      `${PINNED_RUST_CHANNEL}-x86_64-pc-windows-msvc`,
    ]);
    expect(hasPinnedRustToolchain(output)).toBe(true);
  });

  it('detects a missing pinned toolchain', () => {
    const output = 'stable-x86_64-pc-windows-msvc (active, default)\n';
    expect(hasPinnedRustToolchain(output)).toBe(false);
  });

  it('installs the pinned toolchain only when rustup exists and the channel is missing', () => {
    expect(
      decideToolchainProvision({
        platform: 'win32',
        hasRustup: true,
        hasRustToolchain: false,
        hasBazelisk: false,
      }),
    ).toEqual({ installRustToolchain: true, downloadBazelisk: false, requireVsBuildTools: true });
    expect(
      decideToolchainProvision({
        platform: 'win32',
        hasRustup: false,
        hasRustToolchain: false,
        hasBazelisk: false,
      }).installRustToolchain,
    ).toBe(false);
    expect(
      decideToolchainProvision({
        platform: 'win32',
        hasRustup: true,
        hasRustToolchain: true,
        hasBazelisk: false,
      }).installRustToolchain,
    ).toBe(false);
  });

  it('downloads bazelisk only on non-windows platforms when missing', () => {
    expect(
      decideToolchainProvision({
        platform: 'linux',
        hasRustup: true,
        hasRustToolchain: true,
        hasBazelisk: false,
      }),
    ).toEqual({ installRustToolchain: false, downloadBazelisk: true, requireVsBuildTools: false });
    expect(
      decideToolchainProvision({
        platform: 'darwin',
        hasRustup: false,
        hasRustToolchain: false,
        hasBazelisk: true,
      }).downloadBazelisk,
    ).toBe(false);
  });

  it('maps bazelisk release assets and download urls per platform', () => {
    expect(resolveBazeliskAsset('linux', 'x64')).toBe('bazelisk-linux-amd64');
    expect(resolveBazeliskAsset('linux', 'arm64')).toBe('bazelisk-linux-arm64');
    expect(resolveBazeliskAsset('darwin', 'arm64')).toBe('bazelisk-darwin-arm64');
    expect(resolveBazeliskDownloadUrl(PINNED_BAZELISK_VERSION, 'darwin', 'x64')).toBe(
      `https://github.com/bazelbuild/bazelisk/releases/download/${PINNED_BAZELISK_VERSION}/bazelisk-darwin-amd64`,
    );
    expect(() => resolveBazeliskAsset('freebsd', 'x64')).toThrow('不支持的 bazelisk 平台');
  });
});
