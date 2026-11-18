import {
  buildNasArchiveName,
  findNasPlaceholders,
  isValidVersion,
  replaceNasPlaceholders,
  toFnosPlatform,
} from '../nasPackageCore';

describe('NAS 包核心逻辑', () => {
  it('替换全部平台占位符', () => {
    const source = [
      'version=@VERSION@',
      'arch=@ARCH@',
      'checksum=@CHECKSUM@',
      'app=@FNOS_PACKAGE_VERSION@',
      'platform=@FNOS_PLATFORM@',
    ].join('\n');
    const output = replaceNasPlaceholders(source, {
      version: '1.2.3',
      arch: 'x64',
      checksum: '',
      fnosPlatform: 'x86',
    });
    expect(output).toContain('version=1.2.3');
    expect(output).toContain('arch=x64');
    expect(output).toContain('checksum=');
    expect(output).toContain('app=1.2.3');
    expect(output).toContain('platform=x86');
    expect(findNasPlaceholders(output)).toEqual([]);
  });

  it('识别未替换的占位符', () => {
    expect(findNasPlaceholders('version=@VERSION@')).toEqual(['@VERSION@']);
  });

  it('映射 fnOS 架构', () => {
    expect(toFnosPlatform('x64')).toBe('x86');
    expect(toFnosPlatform('arm64')).toBe('arm');
    expect(() => toFnosPlatform('armv7')).toThrow('不支持的 fnOS 架构');
  });

  it('生成稳定包名', () => {
    expect(buildNasArchiveName('synology', '1.2.3', 'x64')).toBe(
      'Yuna-1.2.3-synology-x64.spk',
    );
    expect(buildNasArchiveName('fnos', '1.2.3', 'arm64')).toBe(
      'Yuna-1.2.3-fnos-arm64.fpk',
    );
  });

  it('校验版本号', () => {
    expect(isValidVersion('1.2.3')).toBe(true);
    expect(isValidVersion('1.2.3-beta.1')).toBe(true);
    expect(isValidVersion('1.2')).toBe(false);
    expect(isValidVersion('v1.2.3')).toBe(false);
  });
});
