/**
 * 下载剩余时间与曲线几何纯函数测试。
 */
import { buildAreaPoints, buildCurvePoints, formatDownloadEta } from '../utils/downloadFormat';
import type { TFunction, TParams } from '../../../../../agent-chat/src/i18n';

describe('downloadFormat', () => {
  it('格式化剩余秒数与异常输入', () => {
    expect(formatDownloadEta(0)).toBe('0 秒');
    expect(formatDownloadEta(45)).toBe('45 秒');
    expect(formatDownloadEta(125)).toBe('2 分 5 秒');
    expect(formatDownloadEta(120)).toBe('2 分钟');
    expect(formatDownloadEta(null)).toBe('估算中');
    expect(formatDownloadEta(-5)).toBe('估算中');
  });

  it('把剩余时间交给传入的翻译函数', () => {
    // 记录每次翻译请求的键与参数
    const calls: Array<{ key: string; params?: TParams }> = [];
    // 仅记录调用的翻译桩
    const t: TFunction = (key, params) => {
      calls.push({ key, params });
      return key;
    };
    formatDownloadEta(45, t);
    formatDownloadEta(125, t);
    formatDownloadEta(120, t);
    formatDownloadEta(null, t);
    expect(calls).toEqual([
      { key: 'llm.{{p0}} 秒', params: { p0: 45 } },
      { key: 'llm.{{p0}} 分 {{p1}} 秒', params: { p0: 2, p1: 5 } },
      { key: 'llm.{{p0}} 分钟', params: { p0: 2 } },
      { key: 'llm.估算中', params: undefined },
    ]);
  });

  it('计算折线与面积坐标并限制在画布内', () => {
    expect(buildCurvePoints([], 100, 50)).toBe('');
    const line = buildCurvePoints([0, 50, 100], 100, 50, 100);
    expect(line).toBe('0.0,50.0 50.0,25.0 100.0,0.0');
    expect(buildCurvePoints([10], 100, 50, 20)).toBe('0,25.0 100,25.0');
    const area = buildAreaPoints([50], 100, 50, 100);
    expect(area.endsWith('100,50 0,50')).toBe(true);
  });
});
