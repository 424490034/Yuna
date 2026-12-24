import { SPEECH_SEGMENT_MAX, splitSpeechSegments, toSpeechText } from '../../../../../../agent-chat/src/utils/speechText';

describe('toSpeechText 清洗规则', () => {
  it('移除 HTML 标签与注释', () => {
    const input = '<p>你好</p><!-- 隐藏说明 --><br/>世界';
    expect(toSpeechText(input)).toBe('你好 世界');
  });

  it('解码常见 HTML 实体', () => {
    const input = '&nbsp;A&amp;B &lt;C&gt; &quot;D&quot; &#39;E&#39;';
    expect(toSpeechText(input)).toBe(`A&B <C> "D" 'E'`);
  });

  it('移除围栏代码块与行内代码反引号', () => {
    const input = '开始\n```ts\nconst a = "<div>";\n```\n使用 `foo()` 调用\n~~~html\n<b>略</b>\n~~~\n结束';
    expect(toSpeechText(input)).toBe('开始 使用 foo() 调用 结束');
  });

  it('图片保留 alt、链接保留文字、裸 URL 移除', () => {
    const input = '![架构图](a.png) 与 [文档](https://example.com/doc) 以及 https://raw.example.com/a?b=1';
    expect(toSpeechText(input)).toBe('架构图 与 文档 以及');
  });

  it('表格去掉分隔行与竖线', () => {
    const input = '| 名称 | 数量 |\n| :--- | ---: |\n| 苹果 | 3 |';
    expect(toSpeechText(input)).toBe('名称 数量 苹果 3');
  });

  it('移除标题、引用、列表与分隔线记号', () => {
    const input = '# 标题\n\n> 引用\n\n- 第一项\n1. 第二项\n\n---';
    expect(toSpeechText(input)).toBe('标题 引用 第一项 第二项');
  });

  it('换行与连续空白归一为单个空格', () => {
    const input = '第一行\n\n\n第二行   第三行\t\t第四行';
    expect(toSpeechText(input)).toBe('第一行 第二行 第三行 第四行');
  });

  it('移除 emoji 与零宽字符', () => {
    const input = '完成🎉了\u200B！\uFE0F👍🏻';
    expect(toSpeechText(input)).toBe('完成了！');
  });

  it('合并连续重复的句末标点', () => {
    expect(toSpeechText('太好了！！！！！真的？？？')).toBe('太好了！真的？');
  });

  it('空输入与纯文本保持稳定', () => {
    expect(toSpeechText('')).toBe('');
    expect(toSpeechText('普通文本内容')).toBe('普通文本内容');
  });
});

describe('splitSpeechSegments 分段规则', () => {
  it('按句末标点断句并保留标点', () => {
    expect(splitSpeechSegments('第一句。第二句！第三句？')).toEqual([
      '第一句。',
      '第二句！',
      '第三句？',
    ]);
  });

  it('英文句号同样断句', () => {
    expect(splitSpeechSegments('Hello world. Next sentence!')).toEqual([
      'Hello world.',
      'Next sentence!',
    ]);
  });

  it('长文本按上限切分且每段不超过 200 字', () => {
    const segments = splitSpeechSegments('啊'.repeat(SPEECH_SEGMENT_MAX * 2 + 30));
    expect(segments).toHaveLength(3);
    expect(segments.every((segment) => segment.length <= SPEECH_SEGMENT_MAX)).toBe(true);
    expect(segments.join('')).toHaveLength(SPEECH_SEGMENT_MAX * 2 + 30);
  });

  it('空文本与空白文本返回空数组', () => {
    expect(splitSpeechSegments('')).toEqual([]);
    expect(splitSpeechSegments('  \n  ')).toEqual([]);
  });
});
