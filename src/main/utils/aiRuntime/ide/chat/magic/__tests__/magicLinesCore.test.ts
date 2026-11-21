/**
 * magicLinesCore 测试 — 逐行操作编译、近失形态、分隔空行、块边界与错误拒绝
 */
import { compileLineEdits } from '../magicLinesCore';
import { fileViews } from '../magicViewCore';

/** 示例源码（九行含末尾空行） */
const SOURCE = [
  'function total(items: number[]) {',
  '\tlet sum = 0;',
  '\tfor (const item of items) {',
  '\t\tsum += item;',
  '\t}',
  '\tconsole.log(sum);',
  '\treturn sum;',
  '}',
  '',
].join('\n');

/** 三个短函数 */
const THREE =
  'function a() {\n  return 1;\n}\n\nfunction b() {\n  return 2;\n}\n\nfunction c() {\n  return 3;\n}\n';

/** `count` 个八行函数 step0… */
function longSource(count: number): string {
  return Array.from({ length: count }, (_, n) =>
    [
      `export function step${n}(input: number): number {`,
      '\tconst doubled = input * 2;',
      `\tif (doubled > ${n}) {`,
      `\t\treturn doubled - ${n};`,
      '\t}',
      '\treturn doubled;',
      '}',
      '',
      '',
    ].join('\n'),
  ).join('');
}

/** 应用回复操作；失败返回 `problem: …` */
function after(content: string, reply: string, options: { change?: string; cut?: boolean } = {}): string {
  const views = fileViews(content, options.change ?? 'described change');
  const compiled = compileLineEdits(reply, content, views[0], options.cut);
  if ('problem' in compiled) {
    return `problem: ${compiled.problem}`;
  }
  expect(content.split(compiled.edit.old_string)).toHaveLength(2);
  return content.replace(compiled.edit.old_string, compiled.edit.new_string);
}

describe('compileLineEdits', () => {
  it('一次回复内完成删除、插入、整行替换与行内替换', () => {
    const reply = [
      '["delete",6,6]',
      '["insert","after",2,"\\tlet count = 0;"]',
      '["replace",7,7,"\\treturn sum / count;"]',
      '["sub",4,"+=","-="]',
      '["sub","all","items","values"]',
    ].join('\n');
    expect(after(SOURCE, reply)).toBe(
      [
        'function total(values: number[]) {',
        '\tlet sum = 0;',
        '\tlet count = 0;',
        '\tfor (const item of values) {',
        '\t\tsum -= item;',
        '\t}',
        '\treturn sum / count;',
        '}',
        '',
      ].join('\n'),
    );
  });

  it('sub 行号作为提示：唯一命中按该行处理，多命中给出最近行', () => {
    expect(after(SOURCE, '["sub",3,"sum = 0","sum = 1"]')).toBe(SOURCE.replace('sum = 0', 'sum = 1'));
    expect(after(SOURCE, '["sub",3,"sum","total"]')).toContain('the nearest line that does is 2 or 4');
    expect(after(SOURCE, '["sub","all","nothing","x"]')).toContain('does not contain');
  });

  it('读取 delete/swap/indent/dedent 的近失形态', () => {
    expect(after(SOURCE, '["remove",6]')).toBe(SOURCE.replace('\tconsole.log(sum);\n', ''));
    const swapped = THREE.replace('return 1;', 'return 0;')
      .replace('return 2;', 'return 1;')
      .replace('return 0;', 'return 2;');
    expect(after(THREE, '["swap",2,6]')).toBe(swapped);
    expect(after(THREE, '["swap",2,6,6,2]')).toBe(swapped);
    expect(after(THREE, '["dedent",2,2]')).toBe(THREE.replace('  return 1;', 'return 1;'));
    expect(after(THREE, '["indent",2,2,-2]')).toBe(THREE.replace('  return 1;', 'return 1;'));
    expect(after(THREE, '["indent",2,2]')).toBe(THREE.replace('  return 1;', '    return 1;'));
  });

  it('同一位置多次插入按顺序合并，但不得落到 move 的目标点', () => {
    expect(after(THREE, '["insert","after",2,"  // one"]\n["insert","before",3,"  // two"]')).toBe(
      THREE.replace('  return 1;\n', '  return 1;\n  // one\n  // two\n'),
    );
    expect(after(THREE, '["move",9,11,"before",1]\n["insert","before",1,"// top"]')).toContain(
      'insert at the same place',
    );
  });

  it('块间空行视为分隔符，不受范围边界影响', () => {
    const fn = (name: string, value: number) => `function ${name}() {\n  return ${value};\n}\n`;
    const swapped = `${fn('b', 2)}\n${fn('a', 1)}\n${fn('c', 3)}`;
    expect(after(THREE, '["swap",1,3,5,7]')).toBe(swapped);
    expect(after(THREE, '["swap",1,4,5,8]')).toBe(swapped);

    const moved = `${fn('c', 3)}\n${fn('a', 1)}\n${fn('b', 2)}`;
    expect(after(THREE, '["move",9,11,"before",1]')).toBe(moved);
    expect(after(THREE, '["move",8,11,"before",1]')).toBe(moved);

    expect(after(THREE, '["delete",5,7]')).toBe(`${fn('a', 1)}\n${fn('c', 3)}`);
    expect(after(THREE, '["move",5,7,"after",4]')).toContain('nothing moves');
  });

  it('解包块：删除两条包裹行并减少保留行缩进', () => {
    const wrapped = 'start();\nif (ready) {\n  first();\n\n  second();\n}\nend();\n';
    expect(after(wrapped, '["delete",2,2]\n["dedent",3,5,2]\n["delete",6,6]')).toBe(
      'start();\nfirst();\n\nsecond();\nend();\n',
    );
    expect(after(wrapped, '["dedent",1,3,2]')).toContain('problem: Line 1 does not have the specified indentation');
  });

  it('读取小模型常见包裹形态', () => {
    const deleted = SOURCE.replace('\tconsole.log(sum);\n', '');
    expect(after(SOURCE, '```json\n["delete","6","6"]\n```\nExplanation: line 6 is the log call.')).toBe(deleted);
    expect(after(SOURCE, '[["delete",6,6]]')).toBe(deleted);
    expect(after(SOURCE, '{"delete", 6, 6}')).toBe(deleted);
    // 说明之后又出现操作表示模型修改了答案：整条回复作废
    expect(after(SOURCE, '["delete",6,6]\nWait, that is the wrong line.\n["delete",7,7]')).toContain('problem:');
    expect(after(SOURCE, 'I deleted line 6 as requested.')).toContain('problem:');
  });

  it('仅在操作已写完时才采纳被截断的回复', () => {
    const deleted = SOURCE.replace('\tconsole.log(sum);\n', '');
    expect(after(SOURCE, '["delete",6,6]\nExplanation: the log call is on', { cut: true })).toBe(deleted);
    expect(after(SOURCE, '["delete",6,6]\n["sub",2,"0",', { cut: true })).toContain('problem:');
  });

  it('无法定位的操作直接拒绝而不猜测', () => {
    expect(after(SOURCE, '["delete",3,5]\n["replace",4,4,"x"]')).toContain('same lines');
    expect(after(SOURCE, '["delete",8,12]')).toContain('expected ["delete", first, last]');
    expect(after(SOURCE, '["replace",2,2,"\\tlet sum = 0;"]')).toContain('no changes');
    expect(after(SOURCE, '["erase",6,6]')).toContain('unknown operation');
    // 摘要内未展示的行不能被操作
    const long = longSource(50);
    const change = 'In `step30()`, replace `return doubled - 30;` with `return doubled + 30;`.';
    expect(after(long, '["delete",100,100]', { change })).toContain('not shown');
    expect(after(long, '["sub",244,"- 30","+ 30"]', { change })).toBe(long.replace('doubled - 30;', 'doubled + 30;'));
  });
});
