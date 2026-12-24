/**
 * 模型发现推荐辅助的单元测试。
 */
import type { LocalLlmDiscoverFile } from '../../../../../../../shared/localLlm/contracts';
import {
  VRAM_TIERS_GB,
  defaultTierGb,
  pickRecommendedFile,
  repoFitBadge,
} from '../components/discoverHelpers';

// 构造文件桩
function file(name: string, sizeGb: number, fit: LocalLlmDiscoverFile['fit']): LocalLlmDiscoverFile {
  return {
    name,
    sizeBytes: Math.round(sizeGb * 1024 * 1024 * 1024),
    quantization: name,
    sha256: null,
    fit,
    downloaded: false,
  };
}

describe('defaultTierGb', () => {
  it('按最大单卡显存就近取档位', () => {
    expect(defaultTierGb(12 * 1024 * 1024 * 1024)).toBe(12);
    expect(defaultTierGb(10 * 1024 * 1024 * 1024)).toBe(12);
    expect(defaultTierGb(2 * 1024 * 1024 * 1024)).toBe(4);
    expect(defaultTierGb(30 * 1024 * 1024 * 1024)).toBe(24);
    expect(defaultTierGb(0)).toBe(12);
  });
});

describe('pickRecommendedFile', () => {
  it('优先档位内最小的 fits 文件', () => {
    const files = [file('Q4_K_M', 5, 'fits'), file('IQ3_XS', 1.5, 'fits'), file('F16', 30, 'too_large')];
    expect(pickRecommendedFile(files, 12 * 1024 ** 3)?.name).toBe('IQ3_XS');
  });

  it('无 fits 时回落最小的 partial', () => {
    const files = [file('Q6_K', 20, 'partial'), file('Q8_0', 25, 'partial')];
    expect(pickRecommendedFile(files, 12 * 1024 ** 3)?.name).toBe('Q6_K');
  });

  it('全部 too_large 时返回 null', () => {
    const files = [file('F16', 30, 'too_large'), file('F32', 60, 'too_large')];
    expect(pickRecommendedFile(files, 12 * 1024 ** 3)).toBeNull();
  });

  it('fits 超出档位大小时不推荐', () => {
    const files = [file('Q4_K_M', 10, 'fits')];
    expect(pickRecommendedFile(files, 4 * 1024 ** 3)).toBeNull();
  });
});

describe('repoFitBadge', () => {
  it('有档位内 fits 判为能流畅运行', () => {
    const badge = repoFitBadge([file('Q4_K_M', 5, 'fits')], 12 * 1024 ** 3);
    expect(badge).toEqual({ label: '能流畅运行', tone: 'success' });
  });

  it('仅 partial 判为可能偏紧', () => {
    const badge = repoFitBadge([file('Q6_K', 20, 'partial')], 12 * 1024 ** 3);
    expect(badge?.tone).toBe('warning');
  });

  it('全部 too_large 判为显存不够', () => {
    const badge = repoFitBadge([file('F16', 30, 'too_large')], 12 * 1024 ** 3);
    expect(badge?.tone).toBe('danger');
  });

  it('空列表返回 null', () => {
    expect(repoFitBadge([], 12 * 1024 ** 3)).toBeNull();
  });
});

describe('VRAM_TIERS_GB', () => {
  it('档位覆盖 4 到 24', () => {
    expect([...VRAM_TIERS_GB]).toEqual([4, 8, 12, 16, 24]);
  });
});
