// info cfg:// URL 解析：裸 / 命名空间 / 键 / save 写选择器
import { parseCfgUrl, CFG_URL_PREFIX, CFG_SAVE_SEGMENT } from './ideCfgParseCore';

describe('ideCfgParseCore', () => {
  it('导出前缀与 save 常量', () => {
    expect(CFG_URL_PREFIX).toBe('cfg://');
    expect(CFG_SAVE_SEGMENT).toBe('save');
  });

  it('裸 cfg:// 解析为空段且非 save', () => {
    expect(parseCfgUrl('cfg://')).toEqual({ segments: [], save: false });
  });

  it('点分键解析为段', () => {
    expect(parseCfgUrl('cfg://agent.xdevTools')).toEqual({ segments: ['agent', 'xdevTools'], save: false });
  });

  it('斜杠与点等价分隔', () => {
    expect(parseCfgUrl('cfg://agent/xdevTools')).toEqual({ segments: ['agent', 'xdevTools'], save: false });
  });

  it('末段 save 且段数 > 1 时识别为写选择器', () => {
    expect(parseCfgUrl('cfg://agent/xdevTools/save')).toEqual({ segments: ['agent', 'xdevTools'], save: true });
  });

  it('cfg://save 视为名为 save 的命名空间（非写选择器）', () => {
    expect(parseCfgUrl('cfg://save')).toEqual({ segments: ['save'], save: false });
  });

  it('前缀大小写不敏感', () => {
    expect(parseCfgUrl('CFG://agent.xdevTools')).toEqual({ segments: ['agent', 'xdevTools'], save: false });
  });

  it('query/fragment 被裁掉', () => {
    expect(parseCfgUrl('cfg://agent.xdevTools?x=1#y')).toEqual({ segments: ['agent', 'xdevTools'], save: false });
  });

  it('非 cfg 前缀返回 null', () => {
    expect(parseCfgUrl('skill://x')).toBeNull();
  });

  it('空段被丢弃', () => {
    expect(parseCfgUrl('cfg://agent//xdevTools/')).toEqual({ segments: ['agent', 'xdevTools'], save: false });
  });
});
