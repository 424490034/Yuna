// info 二进制自报版本探测测试（版本提取 / 归一化 / 不一致判定 / 探测容错）

import {
  isReportedVersionMismatch,
  normalizeReportedVersion,
  parseVersionFromOutput,
  probeSelfReportedVersion,
} from '../selfReportedVersion';

describe('parseVersionFromOutput', () => {
  it('从常见 CLI 版本输出中提取版本号', () => {
    expect(parseVersionFromOutput('2.1.235 (Claude Code)')).toBe('2.1.235');
    expect(parseVersionFromOutput('codex-cli 0.147.0')).toBe('0.147.0');
    expect(parseVersionFromOutput('v1.2.3\n')).toBe('1.2.3');
    expect(parseVersionFromOutput('0.2.0-rc.2')).toBe('0.2.0-rc.2');
  });

  it('无版本号时返回 null', () => {
    expect(parseVersionFromOutput('command not found')).toBeNull();
    expect(parseVersionFromOutput('')).toBeNull();
  });
});

describe('normalizeReportedVersion', () => {
  it('去 v 前缀并保留预发布后缀', () => {
    expect(normalizeReportedVersion('v1.2.3')).toBe('1.2.3');
    expect(normalizeReportedVersion('1.2.3-beta.1')).toBe('1.2.3-beta.1');
    expect(normalizeReportedVersion('no-version')).toBeNull();
  });

  it('剥离构建元数据（与安装槽版本比较时不因 build 段误报）', () => {
    expect(normalizeReportedVersion('1.2.3+build.7')).toBe('1.2.3');
    expect(normalizeReportedVersion('1.2.3-rc.2+build.7')).toBe('1.2.3-rc.2');
  });
});

describe('isReportedVersionMismatch', () => {
  it('一致时不算不符', () => {
    expect(isReportedVersionMismatch('2.1.235', '2.1.235')).toBe(false);
    expect(isReportedVersionMismatch('2.1.235', 'v2.1.235')).toBe(false);
  });

  it('不一致时判定不符', () => {
    expect(isReportedVersionMismatch('2.1.235', '2.1.234')).toBe(true);
    expect(isReportedVersionMismatch('2.1.235', '2.1.235-rc.1')).toBe(true);
  });

  it('仅构建元数据差异不算不符', () => {
    expect(isReportedVersionMismatch('0.2.0-rc.2', '0.2.0-rc.2+build.7')).toBe(false);
  });

  it('任一侧缺失或无法解析时视为一致（不误报）', () => {
    expect(isReportedVersionMismatch(undefined, '2.1.235')).toBe(false);
    expect(isReportedVersionMismatch('2.1.235', undefined)).toBe(false);
    expect(isReportedVersionMismatch('unknown', 'unknown')).toBe(false);
  });
});

describe('probeSelfReportedVersion', () => {
  it('执行 --version 并返回解析出的版本', async () => {
    const calls: Array<{ file: string; args: string[] }> = [];
    const reported = await probeSelfReportedVersion({
      executable: 'claude',
      exec: async (file, args) => {
        calls.push({ file, args });
        return '2.1.235 (Claude Code)';
      },
    });
    expect(reported).toBe('2.1.235');
    expect(calls).toEqual([{ file: 'claude', args: ['--version'] }]);
  });

  it('执行失败返回 null（不阻断安装流程）', async () => {
    const reported = await probeSelfReportedVersion({
      executable: 'claude',
      exec: async () => {
        throw new Error('timeout');
      },
    });
    expect(reported).toBeNull();
  });

  it('输出无版本号返回 null', async () => {
    const reported = await probeSelfReportedVersion({
      executable: 'claude',
      exec: async () => 'unknown command',
    });
    expect(reported).toBeNull();
  });
});
