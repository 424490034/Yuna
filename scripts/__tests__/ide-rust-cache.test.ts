import path from 'node:path';
import {
  decideBuildReuse,
  decideCacheReuse,
  isCacheManifest,
  isManifestValid,
  resolveCacheManifestPath,
  type CacheArtifact,
  type CacheManifest,
} from '../ide-rust/cache';

/** 合法清单样例。 */
const manifest: CacheManifest = {
  fingerprint: 'fp-1',
  profile: 'release',
  version: '19.4.1',
  addonSize: 1234,
  addonSha256: 'abc123',
  createdAt: '2026-12-06T00:00:00.000Z',
};

/** 当前构建期望。 */
const expected = { fingerprint: 'fp-1', profile: 'release', version: '19.4.1' };

/** 匹配清单的产物状态。 */
const artifact: CacheArtifact = { exists: true, size: 1234, sha256: 'abc123' };

describe('ide rust cache manifest', () => {
  it('validates manifest shape', () => {
    expect(isCacheManifest(manifest)).toBe(true);
    expect(isCacheManifest(null)).toBe(false);
    expect(isCacheManifest([])).toBe(false);
    expect(isCacheManifest({ ...manifest, addonSize: 'x' })).toBe(false);
    expect(isCacheManifest({ ...manifest, fingerprint: '' })).toBe(false);
    expect(isCacheManifest({ ...manifest, createdAt: undefined })).toBe(false);
  });

  it('matches expected fingerprint, profile and version', () => {
    expect(isManifestValid(manifest, expected)).toBe(true);
    expect(isManifestValid(manifest, { ...expected, fingerprint: 'fp-2' })).toBe(false);
    expect(isManifestValid(manifest, { ...expected, profile: 'local' })).toBe(false);
    expect(isManifestValid(manifest, { ...expected, version: '19.4.2' })).toBe(false);
    expect(isManifestValid({ ...manifest, addonSha256: '' }, expected)).toBe(false);
  });

  it('resolves the manifest path under rust/ide/.cache', () => {
    expect(resolveCacheManifestPath({ root: 'D:/repo', platform: 'win32', arch: 'x64', profile: 'release' })).toBe(
      path.join('D:/repo', 'rust', 'ide', '.cache', 'win32-x64', 'release.json'),
    );
  });
});

describe('ide rust cache reuse decision', () => {
  it('reuses a matching manifest and artifact', () => {
    expect(decideCacheReuse({ manifest, expected, artifact })).toEqual({ reuse: true });
  });

  it('rejects missing or mismatched manifests', () => {
    expect(decideCacheReuse({ manifest: null, expected, artifact }).reuse).toBe(false);
    expect(
      decideCacheReuse({ manifest, expected: { ...expected, fingerprint: 'other' }, artifact }).reuse,
    ).toBe(false);
  });

  it('rejects missing or inconsistent artifacts', () => {
    expect(decideCacheReuse({ manifest, expected, artifact: { exists: false } }).reuse).toBe(false);
    expect(decideCacheReuse({ manifest, expected, artifact: { ...artifact, size: 999 } }).reuse).toBe(false);
    expect(decideCacheReuse({ manifest, expected, artifact: { ...artifact, sha256: 'other' } }).reuse).toBe(false);
  });

  it('forces a rebuild regardless of a valid cache', () => {
    expect(decideBuildReuse({ force: true, manifest, expected, artifact }).reuse).toBe(false);
    expect(decideBuildReuse({ force: false, manifest, expected, artifact }).reuse).toBe(true);
  });
});
