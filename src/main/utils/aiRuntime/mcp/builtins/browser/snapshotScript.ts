// info 页面快照注入脚本
// info 遍历 DOM 产出 AI 友好的文本快照:可交互元素带编号引用,供后续 execute 精确定位操作

// info 脚本说明:
// info - 跳过脚本/样式/元信息等噪音节点与不可见元素
// info - 链接/按钮/输入框/文本域/下拉框/图片等可交互元素标记 [编号] 前缀
// info - 标题按层级转为 markdown 井号
// info - ROOT_ELEMENT 为占位符,调用方替换为具体根元素表达式
export const SNAPSHOT_SCRIPT = `(() => {
  const out = [];
  let n = 0;
  const skip = new Set(['SCRIPT','STYLE','NOSCRIPT','SVG','PATH','META','LINK','BR','HR']);

  function vis(e) {
    if (!e.getBoundingClientRect) return false;
    const r = e.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return false;
    const s = getComputedStyle(e);
    return s.display !== 'none' && s.visibility !== 'hidden';
  }

  function walk(node) {
    if (node.nodeType === 3) {
      const t = node.textContent.trim();
      if (t) out.push(t);
      return;
    }
    if (node.nodeType !== 1) return;
    if (skip.has(node.tagName)) return;
    if (!vis(node)) return;

    const tag = node.tagName;
    const r = ++n;

    if (tag === 'A' && node.href) {
      const t = node.textContent.trim();
      if (t) out.push('[' + r + '] link: ' + t + ' (' + node.href + ')');
      return;
    }
    if (tag === 'BUTTON' || (tag === 'INPUT' && (node.type === 'submit' || node.type === 'button'))) {
      out.push('[' + r + '] button: ' + (node.textContent.trim() || node.value || ''));
      return;
    }
    if (tag === 'INPUT') {
      if (node.type === 'hidden') return;
      out.push('[' + r + '] input(' + (node.type || 'text') + '): ' + (node.name || node.placeholder || ''));
      return;
    }
    if (tag === 'TEXTAREA') {
      out.push('[' + r + '] textarea: ' + (node.name || node.placeholder || ''));
      return;
    }
    if (tag === 'SELECT') {
      const sel = node.options && node.options[node.selectedIndex];
      out.push('[' + r + '] select: ' + (sel ? sel.text : node.name || ''));
      return;
    }
    if (tag === 'IMG' && node.alt) {
      out.push('[' + r + '] img: ' + node.alt);
      return;
    }
    if (/^H[1-6]$/.test(tag)) {
      const level = tag[1];
      out.push('\\n' + '#'.repeat(+level) + ' ' + node.textContent.trim() + '\\n');
      return;
    }

    for (const c of node.childNodes) walk(c);
  }

  walk(ROOT_ELEMENT);
  return out.join('\\n');
})()`;
