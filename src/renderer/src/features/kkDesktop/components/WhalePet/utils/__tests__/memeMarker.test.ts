/**
 * memeMarker.test.ts — 气泡配图标记解析测试。
 */
import { splitMemeMarker } from '../memeMarker';

describe('splitMemeMarker', () => {
  it('拆出末尾配图标记并保留正文', () => {
    expect(splitMemeMarker('嘿嘿\n（配图：开心）')).toEqual({ text: '嘿嘿', memeName: '开心' });
  });

  it('无标记时原样返回且贴纸名为空', () => {
    expect(splitMemeMarker('普通的一句话')).toEqual({ text: '普通的一句话', memeName: '' });
  });

  it('空文案返回空结果', () => {
    expect(splitMemeMarker('')).toEqual({ text: '', memeName: '' });
  });

  it('正文中段的配图字样不误判', () => {
    expect(splitMemeMarker('（配图：开心）在开头\n后面还有话')).toEqual({
      text: '（配图：开心）在开头\n后面还有话',
      memeName: '',
    });
  });
});
