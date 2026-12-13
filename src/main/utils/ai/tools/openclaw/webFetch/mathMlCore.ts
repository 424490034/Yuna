/**
 * MathML 转 TeX：按结构元素递归还原源码，符号表映射常见数学字形
 */

/** 常见数学符号到 TeX 命令的映射 */
const MATH_SYMBOLS: Record<string, string> = {
  'α': '\\alpha ',
  'β': '\\beta ',
  'γ': '\\gamma ',
  'δ': '\\delta ',
  'ε': '\\epsilon ',
  'θ': '\\theta ',
  'λ': '\\lambda ',
  'μ': '\\mu ',
  'π': '\\pi ',
  'ρ': '\\rho ',
  'σ': '\\sigma ',
  'φ': '\\phi ',
  'ω': '\\omega ',
  'Δ': '\\Delta ',
  'Σ': '\\Sigma ',
  'Ω': '\\Omega ',
  '±': '\\pm ',
  '×': '\\times ',
  '÷': '\\div ',
  '⋅': '\\cdot ',
  '≠': '\\ne ',
  '≤': '\\le ',
  '≥': '\\ge ',
  '≈': '\\approx ',
  '∞': '\\infty ',
  '∑': '\\sum ',
  '∏': '\\prod ',
  '∫': '\\int ',
  '∂': '\\partial ',
  '∇': '\\nabla ',
  '→': '\\to ',
  '∈': '\\in ',
};

/** 取元素本地标签名 */
function localName(el: Element): string {
  const raw = el.tagName.toLowerCase();
  const at = raw.indexOf(':');
  return at >= 0 ? raw.slice(at + 1) : raw;
}

/** 读取元素自身直接文本子节点 */
function directText(el: Element): string {
  let out = '';
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3) {
      out += node.nodeValue ?? '';
    }
  }
  return out;
}

/** MathML 文本节点转 TeX */
function emitText(text: string, out: string[]): void {
  for (const ch of text.trim()) {
    if (ch === '\u2061' || ch === '\u2062' || ch === '\u2063') {
      continue;
    }
    if (ch === '−') {
      out.push('-');
      continue;
    }
    out.push(MATH_SYMBOLS[ch] ?? ch);
  }
}

/** 取元素直接子元素列表 */
function childElements(el: Element): Element[] {
  return Array.from(el.children);
}

/** 递归转换 MathML 元素为 TeX */
function emitNode(el: Element, out: string[]): void {
  const name = localName(el);
  const kids = childElements(el);
  switch (name) {
    case 'annotation':
    case 'annotation-xml':
    case 'mphantom':
      return;
    case 'mfrac': {
      out.push('\\frac{');
      if (kids[0]) emitNode(kids[0], out);
      out.push('}{');
      if (kids[1]) emitNode(kids[1], out);
      out.push('}');
      return;
    }
    case 'msqrt': {
      out.push('\\sqrt{');
      for (const kid of kids) emitNode(kid, out);
      out.push('}');
      return;
    }
    case 'mroot': {
      out.push('\\sqrt[');
      if (kids[1]) emitNode(kids[1], out);
      out.push(']{');
      if (kids[0]) emitNode(kids[0], out);
      out.push('}');
      return;
    }
    case 'msub':
    case 'msup':
    case 'msubsup':
    case 'munder':
    case 'mover':
    case 'munderover': {
      if (kids[0]) emitNode(kids[0], out);
      if (['msub', 'msubsup', 'munder', 'munderover'].includes(name) && kids[1]) {
        out.push('_{');
        emitNode(kids[1], out);
        out.push('}');
      }
      const supIndex = name === 'msubsup' || name === 'munderover' ? 2 : 1;
      if (['msup', 'msubsup', 'mover', 'munderover'].includes(name) && kids[supIndex]) {
        out.push('^{');
        emitNode(kids[supIndex], out);
        out.push('}');
      }
      return;
    }
    case 'mfenced': {
      out.push(el.getAttribute('open') ?? '(');
      const separator = Array.from((el.getAttribute('separators') ?? ',').replace(/\s+/g, ''));
      kids.forEach((kid, index) => {
        if (index > 0) out.push(separator[index - 1] ?? separator[separator.length - 1] ?? ',');
        emitNode(kid, out);
      });
      out.push(el.getAttribute('close') ?? ')');
      return;
    }
    case 'mtable':
    case 'mtr':
    case 'mlabeledtr': {
      const matrix = name === 'mtable';
      if (matrix) out.push('\\begin{matrix}');
      const sep = matrix ? ' \\\\ ' : ' & ';
      kids.forEach((kid, index) => {
        if (index > 0) out.push(sep);
        emitNode(kid, out);
      });
      if (matrix) out.push('\\end{matrix}');
      return;
    }
    case 'mtext':
    case 'ms': {
      out.push('\\text{');
      for (const ch of directText(el)) {
        if (ch === '\\') out.push('\\textbackslash{}');
        else if (ch === '^') out.push('\\textasciicircum{}');
        else if (ch === '~') out.push('\\textasciitilde{}');
        else if ('{}_#%&$'.includes(ch)) out.push(`\\${ch}`);
        else out.push(ch);
      }
      out.push('}');
      return;
    }
    default:
      for (const node of Array.from(el.childNodes)) {
        if (node.nodeType === 3) emitText(node.nodeValue ?? '', out);
        else if (node.nodeType === 1) emitNode(node as Element, out);
      }
  }
}

/** 将 MathML 元素转换为 TeX 源码 */
export function mathmlToTex(mathEl: Element): string {
  const out: string[] = [];
  emitNode(mathEl, out);
  return out.join('');
}
