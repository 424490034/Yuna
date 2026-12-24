// info thinkTagFilter 测试：成对的标签 / 孤立闭合 / 孤立标签 / 空行折叠 / 对象内容

import { stripThinkTags, hasThinkTags, filterMessageContent } from '../../../../../../agent-chat/src/utils/thinkTagFilter';

describe('hasThinkTags', () => {
  it('识别开/闭/孤立闭合标签', () => {
    expect(hasThinkTags('<think>x</think>')).toBe(true);
    expect(hasThinkTags('<thinking>y</thinking>')).toBe(true);
    expect(hasThinkTags('answer</think>')).toBe(true);
    expect(hasThinkTags('plain text')).toBe(false);
    expect(hasThinkTags('')).toBe(false);
  });
});

describe('stripThinkTags', () => {
  it('移除完整 think / thinking 块', () => {
    expect(stripThinkTags('Before<think>internal</think>After')).toBe('BeforeAfter');
    expect(stripThinkTags('<thinking>deep</thinking>Answer')).toBe('Answer');
  });

  it('省略开标签：移除首个孤立 </think> 之前的全部内容（保留其后原始文本）', () => {
    expect(stripThinkTags('thinking content\n</think>\nresponse')).toBe('\nresponse');
  });

  it('孤立闭合标签丢弃其前导内容，并折叠空行', () => {
    expect(stripThinkTags('a</think>b')).toBe('b');
    // info 空行折叠仅在存在思考标签时触发（无标签早返回原样）
    expect(stripThinkTags('a<think>x</think>\n\n\n\nb')).toBe('a\n\nb');
  });

  it('无标签原样返回', () => {
    expect(stripThinkTags('plain')).toBe('plain');
  });
});

describe('filterMessageContent', () => {
  it('字符串内容剥离', () => {
    expect(filterMessageContent('<think>x</think>hi')).toBe('hi');
    expect(filterMessageContent('plain')).toBe('plain');
  });

  it('对象 content 字段剥离', () => {
    expect(filterMessageContent({ content: '<think>x</think>hi', extra: 1 })).toEqual({
      content: 'hi',
      extra: 1,
    });
  });
});
