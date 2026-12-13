/**
 * 公式源码恢复：定界 TeX 扫描、MathML 转换与多渲染器去视觉重复
 * @jest-environment node
 */
import {
  formulaFromSource,
  mathmlToTex,
  recoverFormula,
  scanDelimited,
} from '../mathSourceCore';

describe('scanDelimited 定界扫描', () => {
  it('识别行内 $...$ 与转义分隔符', () => {
    const scan = scanDelimited('cost $x^2$ end');
    expect(scan).toMatchObject({ tex: 'x^2', display: false });
    expect(scanDelimited('escaped \\$x\\$ only')).toBeNull();
  });

  it('识别 \\(...\\)、\\[...\\] 与 $$...$$', () => {
    expect(scanDelimited('a \\(a+b\\) b')).toMatchObject({ tex: 'a+b', display: false });
    expect(scanDelimited('\\[x\\]')).toMatchObject({ tex: 'x', display: true });
    expect(scanDelimited('$$y$$')).toMatchObject({ tex: 'y', display: true });
  });

  it('货币金额不误判为公式', () => {
    expect(scanDelimited('Price is $5 and $6 today')).toBeNull();
  });
});

describe('formulaFromSource 源码规范化', () => {
  it('剥离整体包裹的分隔符并合并展示标记', () => {
    expect(formulaFromSource('$$x$$', false)).toEqual({ tex: 'x', display: true });
    expect(formulaFromSource('  y  ', false)).toEqual({ tex: 'y', display: false });
    expect(formulaFromSource('   ', false)).toBeNull();
  });
});

describe('mathmlToTex MathML 转换', () => {
  async function parse(html: string): Promise<Element> {
    const { parseHTML } = await import('linkedom');
    const { document } = parseHTML(html) as unknown as { document: Document };
    return document.querySelector('math') as Element;
  }

  it('分式、根式与上下标', async () => {
    expect(mathmlToTex(await parse('<math><mfrac><mi>a</mi><mi>b</mi></mfrac></math>'))).toBe(
      '\\frac{a}{b}',
    );
    expect(mathmlToTex(await parse('<math><msqrt><mi>x</mi></msqrt></math>'))).toBe('\\sqrt{x}');
    expect(
      mathmlToTex(await parse('<math><msubsup><mi>x</mi><mn>1</mn><mn>2</mn></msubsup></math>')),
    ).toBe('x_{1}^{2}');
  });

  it('符号映射与文本包裹', async () => {
    expect(mathmlToTex(await parse('<math><mi>α</mi></math>'))).toBe('\\alpha ');
    expect(mathmlToTex(await parse('<math><mtext>x_y</mtext></math>'))).toBe('\\text{x\\_y}');
  });
});

describe('recoverFormula 多渲染器恢复', () => {
  async function parseEl(html: string, selector: string): Promise<Element> {
    const { parseHTML } = await import('linkedom');
    const { document } = parseHTML(html) as unknown as { document: Document };
    return document.querySelector(selector) as Element;
  }

  it('KaTeX 取 annotation 源码', async () => {
    const el = await parseEl(
      '<span class="katex"><span class="katex-mathml"><math><semantics>' +
        '<annotation encoding="application/x-tex">x^2</annotation>' +
        '</semantics></math></span><span class="katex-html">x2</span></span>',
      '.katex',
    );
    expect(recoverFormula(el)).toEqual({ tex: 'x^2', display: false });
  });

  it('MathJax 取源码脚本', async () => {
    const el = await parseEl(
      '<span class="MathJax"><span class="MathJax_Preview">x</span>' +
        '<script type="math/tex">x+1</script></span>',
      '.MathJax',
    );
    expect(recoverFormula(el)).toEqual({ tex: 'x+1', display: false });
  });

  it('data-latex 属性优先', async () => {
    const el = await parseEl(
      '<span class="math" data-latex="\\frac{1}{2}" data-display="block">x</span>',
      '.math',
    );
    expect(recoverFormula(el)).toEqual({ tex: '\\frac{1}{2}', display: true });
  });
});
