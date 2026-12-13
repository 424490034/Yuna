/**
 * 公式源码恢复：从 MathJax、KaTeX、MathML 与定界 TeX 中提取原始源码
 * 视觉渲染副本（KaTeX html、MathJax 预览）不参与输出，避免重复
 */
import { formulaFromSource, type TeXFormula } from './mathDelimitedCore';
import { mathmlToTex } from './mathMlCore';

export { formulaFromSource, scanDelimited, type TeXFormula } from './mathDelimitedCore';
export { mathmlToTex } from './mathMlCore';

/** 取元素本地标签名（去掉命名空间前缀并转小写） */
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

/** 解析 URL 查询串中的百分号编码 */
function decodeQuery(query: string): string | null {
  if (!query.includes('%')) {
    return query;
  }
  try {
    return decodeURIComponent(query.replace(/\+/g, ' '));
  } catch {
    return null;
  }
}

/** 判断是否 MathJax 源码脚本 */
function isMathTexScript(el: Element): boolean {
  const type = (el.getAttribute('type') ?? '').toLowerCase();
  return type.startsWith('math/tex');
}

/** 在元素内查找 MathJax 源码脚本 */
function findMathTexScript(el: Element, includeSelf: boolean): Element | null {
  if (includeSelf && isMathTexScript(el)) {
    return el;
  }
  for (const script of Array.from(el.querySelectorAll('script'))) {
    if (isMathTexScript(script)) {
      return script;
    }
  }
  return null;
}

/** 判断元素是否为公式容器（用于外层替换） */
export function looksLikeFormula(el: Element): boolean {
  const name = localName(el);
  if (name === 'math' || name === 'mjx-container' || name === 'mjx-assistive-mml') {
    return true;
  }
  if (name === 'script' && isMathTexScript(el)) {
    return true;
  }
  if (
    el.hasAttribute('data-latex') ||
    el.hasAttribute('data-tex') ||
    el.hasAttribute('data-mathml-latex')
  ) {
    return true;
  }
  const classes = (el.getAttribute('class') ?? '').toLowerCase().split(/\s+/);
  return classes.some((cls) =>
    ['katex', 'katex-display', 'katex-mathml', 'mathjax', 'mathjax_display', 'mwe-math-element'].includes(
      cls,
    ),
  );
}

/** 判断展示公式（块级） */
function isDisplay(el: Element, classes: string[]): boolean {
  const attr = (name: string): boolean => {
    const value = el.getAttribute(name);
    return value === 'block' || value === 'true';
  };
  return (
    attr('display') ||
    attr('data-display') ||
    classes.some((cls) =>
      ['katex-display', 'mathjax_display', 'mwe-math-fallback-image-display'].includes(cls),
    )
  );
}

/** 从任意公式容器恢复 TeX 源码 */
export function recoverFormula(el: Element): TeXFormula | null {
  const name = localName(el);
  const classes = (el.getAttribute('class') ?? '').toLowerCase().split(/\s+/);
  const display = isDisplay(el, classes);
  // MathJax 源码脚本（自身或容器内）优先
  const script = findMathTexScript(el, name === 'script');
  if (script) {
    const type = (script.getAttribute('type') ?? '').toLowerCase();
    return formulaFromSource(directText(script), display || type.includes('mode=display'));
  }
  // 显式携带源码的属性
  for (const attr of ['data-latex', 'data-tex', 'data-mathml-latex']) {
    const value = el.getAttribute(attr);
    if (value && value.trim()) {
      return formulaFromSource(value, display);
    }
  }
  // 图片式公式：alt 或 src 查询串中的源码
  if (name === 'img') {
    const alt = (el.getAttribute('alt') ?? '').trim();
    if (
      classes.some((cls) =>
        ['latex', 'mwe-math-fallback-image-inline', 'mwe-math-fallback-image-display'].includes(cls),
      )
    ) {
      return formulaFromSource(alt, display);
    }
    const src = el.getAttribute('src');
    if (!src) return null;
    const [path, query] = src.split('?');
    if (!query) return null;
    const file = path.split('/').pop() ?? '';
    const mime = file === 'mimetex.cgi';
    const codec = (file === 'svg.latex' || file === 'gif.latex' || file === 'png.latex') && src.includes('codecogs.');
    if (!mime && !codec) return null;
    const decoded = decodeQuery(query);
    return decoded ? formulaFromSource(decoded, display) : null;
  }
  const isWrapper =
    name === 'math' ||
    name === 'mjx-container' ||
    name === 'mjx-assistive-mml' ||
    classes.some((cls) => ['katex', 'katex-display', 'katex-mathml', 'mwe-math-element'].includes(cls));
  if (!isWrapper) {
    return null;
  }
  const math = name === 'math' ? el : el.querySelector('math');
  if (!math) {
    return null;
  }
  const block = display || math.getAttribute('display') === 'block';
  for (const annotation of Array.from(math.querySelectorAll('annotation'))) {
    const encoding = (annotation.getAttribute('encoding') ?? '').trim().toLowerCase();
    if (encoding === 'application/x-tex' || encoding === 'application/x-latex' || encoding === 'text/latex') {
      const formula = formulaFromSource(directText(annotation), block);
      if (formula) return formula;
    }
  }
  const alttext = math.getAttribute('alttext');
  if (alttext) {
    const formula = formulaFromSource(alttext, block);
    if (formula) return formula;
  }
  return formulaFromSource(mathmlToTex(math), block);
}
