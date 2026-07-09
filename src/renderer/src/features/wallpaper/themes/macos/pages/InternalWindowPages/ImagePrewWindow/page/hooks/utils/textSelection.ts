type SelectionState = {
  el: HTMLElement;
  range: Range;
};

export const getSelectionState = (
  selectedItem: HTMLElement | null,
): SelectionState | null => {
  try {
    const sel = window.getSelection?.();
    if (!sel || sel.rangeCount === 0) return null;
    const r = sel.getRangeAt(0);
    if (r.collapsed) return null;
    let node: Node | null = r.commonAncestorContainer;
    if (node && node.nodeType === Node.TEXT_NODE) {
      node = node.parentElement;
    }
    const textEl =
      node && node instanceof HTMLElement
        ? (node.closest('.text-content') as HTMLElement | null)
        : null;
    if (!textEl || !selectedItem || !selectedItem.contains(textEl)) return null;
    const saved = document.createRange();
    saved.setStart(r.startContainer, r.startOffset);
    saved.setEnd(r.endContainer, r.endOffset);
    return { el: textEl, range: saved };
  } catch {
    return null;
  }
};

export const applyStyleToRange = (
  textEl: HTMLElement,
  range: Range,
  styleObj: Record<string, string>,
) => {
  try {
    if (!range || range.collapsed) return false;
    if (
      !textEl.contains(range.startContainer) ||
      !textEl.contains(range.endContainer)
    ) {
      return false;
    }
    const frag = range.cloneContents();
    if (!frag || !frag.textContent || !frag.textContent.length) return false;
    const wrapper = document.createElement('span');
    Object.entries(styleObj).forEach(([k, v]) => {
      try {
        wrapper.style.setProperty(k, v);
      } catch {
        /* setProperty failed */
      }
    });
    wrapper.appendChild(frag);
    range.deleteContents();
    range.insertNode(wrapper);
    try {
      const after = document.createRange();
      after.selectNodeContents(wrapper);
      after.collapse(false);
      const sel = window.getSelection?.();
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(after);
      }
    } catch {
      /* selection range update failed */
    }
    try {
      textEl.normalize();
    } catch {
      /* normalize failed */
    }
    return true;
  } catch {
    return false;
  }
};

export const applyFontSizeToWholeText = (textEl: HTMLElement, px: number) => {
  try {
    textEl.style.fontSize = `${px}px`;
    const descendants = textEl.querySelectorAll('*');
    descendants.forEach((el) => {
      if (el instanceof HTMLElement) el.style.fontSize = '';
    });
    textEl.normalize();
  } catch {
    /* applyFontSizeToWholeText failed */
  }
};

export const applyColorToWholeText = (textEl: HTMLElement, color: string) => {
  try {
    textEl.style.color = color;
    const descendants = textEl.querySelectorAll('*');
    descendants.forEach((el) => {
      if (el instanceof HTMLElement) el.style.color = '';
    });
    textEl.normalize();
  } catch {
    /* applyColorToWholeText failed */
  }
};

export const getTextStyleFromSelection = (
  textEl: HTMLElement,
  selectionState: SelectionState | null,
) => {
  let target: Element = textEl;
  if (selectionState && selectionState.el === textEl) {
    let node: Node | null = selectionState.range.startContainer;
    if (node && node.nodeType === Node.TEXT_NODE) {
      node = node.parentElement;
    }
    if (node instanceof Element && textEl.contains(node)) {
      target = node;
    }
  }
  const cs = getComputedStyle(target);
  const fontSize = parseInt(cs.fontSize || '16', 10) || 16;
  const color = cs.color || 'currentColor';
  return { fontSize, color };
};

export type { SelectionState };
