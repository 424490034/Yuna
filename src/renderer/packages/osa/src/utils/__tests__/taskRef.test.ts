import { linkTaskRefs, splitTaskRefs, type TaskRefNode } from '../taskRef';

describe('splitTaskRefs', () => {
  it('没有任务编号时原样返回一个文本片段', () => {
    expect(splitTaskRefs('今天大家把页面做完')).toEqual([{ kind: 'text', text: '今天大家把页面做完' }]);
    expect(splitTaskRefs('')).toEqual([]);
  });

  it('把句子里的多个任务编号切成独立引用', () => {
    expect(splitTaskRefs('先做 task-12，再做 task-3。')).toEqual([
      { kind: 'text', text: '先做 ' },
      { kind: 'task', taskId: 'task-12' },
      { kind: 'text', text: '，再做 ' },
      { kind: 'task', taskId: 'task-3' },
      { kind: 'text', text: '。' },
    ]);
  });

  it('编号紧挨中文也命中，开头结尾的编号不留下空文本片段', () => {
    expect(splitTaskRefs('task-1')).toEqual([{ kind: 'task', taskId: 'task-1' }]);
    expect(splitTaskRefs('看看task-7吧')).toEqual([
      { kind: 'text', text: '看看' },
      { kind: 'task', taskId: 'task-7' },
      { kind: 'text', text: '吧' },
    ]);
  });

  it('只认 task-1 ~ task-9999：越界与非法编号都不命中', () => {
    expect(splitTaskRefs('task-1 和 task-9999')).toEqual([
      { kind: 'task', taskId: 'task-1' },
      { kind: 'text', text: ' 和 ' },
      { kind: 'task', taskId: 'task-9999' },
    ]);
    for (const text of ['task-0', 'task-0001', 'task-10000', 'task-12345', 'task-', 'TASK-1']) {
      expect(splitTaskRefs(text)).toEqual([{ kind: 'text', text }]);
    }
  });

  it('不是独立单词的 task 编号不命中（attack-12、subtask-3、task-5a）', () => {
    for (const text of ['attack-12', 'subtask-3', 'task-5a', 'my-task-8x', 'x-task-8']) {
      expect(splitTaskRefs(text)).toEqual([{ kind: 'text', text }]);
    }
  });

  it('重复调用不会因全局正则的 lastIndex 残留而漏掉编号', () => {
    const first = splitTaskRefs('task-2 和 task-9');
    expect(first.filter((part) => part.kind === 'task')).toHaveLength(2);
    expect(splitTaskRefs('再做 task-4')).toEqual([
      { kind: 'text', text: '再做 ' },
      { kind: 'task', taskId: 'task-4' },
    ]);
  });

  it('语法树里把正文的任务编号换成内部链接，代码与已有链接保持原样', () => {
    const tree: TaskRefNode = {
      type: 'root',
      children: [
        {
          type: 'paragraph',
          children: [
            { type: 'text', value: '先做 task-3 再做 task-4' },
            { type: 'inlineCode', value: 'task-5' },
            { type: 'link', url: 'https://example.com', children: [{ type: 'text', value: 'task-6' }] },
          ],
        },
        { type: 'code', value: 'task-7' },
      ],
    };
    linkTaskRefs(tree);
    const paragraph = tree.children?.[0];
    expect(paragraph?.children?.slice(0, 2)).toEqual([
      { type: 'text', value: '先做 ' },
      { type: 'link', url: '#task-3', children: [{ type: 'text', value: 'task-3' }] },
    ]);
    expect(paragraph?.children?.some((child) => child.type === 'link' && child.url === '#task-4')).toBe(true);
    // 行内代码与已有链接不改
    expect(paragraph?.children?.some((child) => child.type === 'inlineCode' && child.value === 'task-5')).toBe(true);
    expect(paragraph?.children?.some((child) => child.type === 'link' && child.url === 'https://example.com')).toBe(true);
    expect(paragraph?.children?.some((child) => child.url === '#task-5' || child.url === '#task-6')).toBe(false);
    // 代码块保持原样
    expect(tree.children?.[1]).toEqual({ type: 'code', value: 'task-7' });
  });
});
