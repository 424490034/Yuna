// UI 冒烟核心单测：参数解析、快照判定与汇总
import {
  detectGuiUnavailable,
  evaluatePanelSnapshot,
  findDuplicateHeadings,
  findDuplicateTestIds,
  isTransparentColor,
  normalizeHeading,
  parseSmokeArgs,
  resolveThemePasses,
  summarizeVerdicts,
  type PanelSnapshot,
  type PanelVerdict,
} from '../lib/ui-smoke-core';

// 构造合法快照
function makeSnapshot(overrides: Partial<PanelSnapshot> = {}): PanelSnapshot {
  return {
    id: 'provider',
    theme: 'light',
    scheme: 'light',
    visible: true,
    textLength: 32,
    elementCount: 6,
    headings: ['已添加'],
    background: 'rgb(255, 255, 255)',
    foreground: 'rgb(20, 20, 20)',
    ...overrides,
  };
}

// 构造判定结果
function makeVerdict(overrides: Partial<PanelVerdict> = {}): PanelVerdict {
  return {
    id: 'provider',
    theme: 'light',
    status: 'pass',
    reasons: [],
    ...overrides,
  };
}

describe('ui-smoke-core', () => {
  describe('标题与颜色工具', () => {
    it('规范化标题时压缩空白并忽略大小写', () => {
      expect(normalizeHeading('  Provider   Models  ')).toBe('provider models');
    });

    it('检测忽略空白与大小写的重复标题', () => {
      expect(findDuplicateHeadings(['Models', ' models ', 'Usage', ''])).toEqual(['Models']);
    });

    it('识别透明颜色', () => {
      expect(isTransparentColor('transparent')).toBe(true);
      expect(isTransparentColor('rgba(0, 0, 0, 0)')).toBe(true);
      expect(isTransparentColor('rgb(1, 2, 3)')).toBe(false);
    });

    it('检测重复测试标识并忽略空值', () => {
      expect(findDuplicateTestIds(['settings-search-panel', ' editor-bottom-panel ', 'settings-search-panel', ''])).toEqual([
        'settings-search-panel',
      ]);
      expect(findDuplicateTestIds(['a', 'b'])).toEqual([]);
    });
  });

  describe('参数解析', () => {
    it('默认附加关闭、双主题与默认超时', () => {
      expect(parseSmokeArgs([])).toEqual({ attach: false, theme: 'both', timeoutMs: 180_000 });
    });

    it('解析附加、主题与超时参数', () => {
      expect(parseSmokeArgs(['--attach', '--theme=dark', '--timeout=5000'])).toEqual({
        attach: true,
        theme: 'dark',
        timeoutMs: 5000,
      });
    });

    it('空格形式主题参数也能解析，非法值回落双主题', () => {
      expect(parseSmokeArgs(['--theme', 'light']).theme).toBe('light');
      expect(parseSmokeArgs(['--theme=blue']).theme).toBe('both');
    });

    it('双主题展开为明暗两轮', () => {
      expect(resolveThemePasses('both')).toEqual(['light', 'dark']);
      expect(resolveThemePasses('dark')).toEqual(['dark']);
    });
  });

  describe('面板快照判定', () => {
    it('合法快照判定通过', () => {
      expect(evaluatePanelSnapshot(makeSnapshot())).toEqual(makeVerdict());
    });

    it('不可见或内容过少判定空白失败', () => {
      const invisible = evaluatePanelSnapshot(makeSnapshot({ visible: false }));
      expect(invisible.status).toBe('fail');
      expect(invisible.reasons).toContain('面板不可见');
      const blank = evaluatePanelSnapshot(makeSnapshot({ textLength: 2 }));
      expect(blank.reasons).toContain('面板内容为空或过少');
    });

    it('重复标题判定失败', () => {
      const verdict = evaluatePanelSnapshot(
        makeSnapshot({ headings: ['已添加', '已添加'], id: 'observability' }),
      );
      expect(verdict.status).toBe('fail');
      expect(verdict.reasons.some((reason) => reason.includes('重复标题'))).toBe(true);
    });

    it('重复测试标识判定失败', () => {
      const verdict = evaluatePanelSnapshot(
        makeSnapshot({ testIds: ['settings-search-panel', 'settings-search-panel'], id: 'search' }),
      );
      expect(verdict.status).toBe('fail');
      expect(verdict.reasons.some((reason) => reason.includes('重复测试标识'))).toBe(true);
    });

    it('文本裁剪判定失败', () => {
      const verdict = evaluatePanelSnapshot(makeSnapshot({ clippedCount: 2, id: 'diagnostics' }));
      expect(verdict.status).toBe('fail');
      expect(verdict.reasons).toContain('文本裁剪：2 处');
    });

    it('主题不一致与透明颜色判定失败', () => {
      const verdict = evaluatePanelSnapshot(
        makeSnapshot({ scheme: 'dark', theme: 'light', background: 'transparent' }),
      );
      expect(verdict.status).toBe('fail');
      expect(verdict.reasons.some((reason) => reason.includes('主题不一致'))).toBe(true);
      expect(verdict.reasons).toContain('背景色为空或透明');
    });
  });

  describe('汇总与 GUI 探测', () => {
    it('全部通过返回 pass', () => {
      expect(summarizeVerdicts([makeVerdict()], [])).toMatchObject({
        status: 'pass',
        total: 1,
        passed: 1,
        failed: 0,
      });
    });

    it('仅跳过返回 skipped，并保留可执行步骤原因', () => {
      const summary = summarizeVerdicts([], ['未找到 GUI']);
      expect(summary.status).toBe('skipped');
      expect(summary.reasons).toEqual(['未找到 GUI']);
    });

    it('失败优先于跳过', () => {
      const summary = summarizeVerdicts([makeVerdict({ status: 'fail', reasons: ['空白'] })], ['无 GUI']);
      expect(summary.status).toBe('fail');
      expect(summary.failed).toBe(1);
    });

    it('缺少 Electron 或无显示环境时给出跳过原因', () => {
      expect(detectGuiUnavailable({ platform: 'win32', env: {}, electronPresent: false })).toContain(
        'Electron',
      );
      expect(
        detectGuiUnavailable({ platform: 'linux', env: {}, electronPresent: true }),
      ).toContain('DISPLAY');
      expect(
        detectGuiUnavailable({
          platform: 'linux',
          env: { DISPLAY: ':0' },
          electronPresent: true,
        }),
      ).toBeNull();
    });
  });
});
