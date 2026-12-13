// info 输入编辑器：纯文本 contenteditable，唯一富节点是快捷指令 chip；发送时把 chip 展开为完整提示词
import type { ClipboardEvent, KeyboardEvent, ReactNode, Ref } from 'react';
import { useEffect, useImperativeHandle, useRef, useState } from 'react';

/** 从编辑器读出的内容 */
export interface EditorContent {
  /** 展示文本：chip 显示为 /name */
  display: string;
  /** 发送文本：chip 替换为 expand(id)，缺失时保留 /name */
  expanded: string;
  /** 按顺序出现的快捷指令 id */
  shortcutIds: string[];
}

/** 父组件对编辑器的句柄 */
export interface EditorHandle {
  focus(): void;
  read(expand: (shortcutId: string) => string | undefined): EditorContent;
  /** 替换全部内容并把光标移到末尾 */
  setText(text: string): void;
  /** 在现有内容前插入文本，保留 chip */
  prepend(text: string): void;
  clear(): void;
  /** 把正在输入的 /query 替换为 chip，或直接删除（命令/动作） */
  resolveSlash(chip: { id: string; name: string } | null): void;
}

/** 光标处的 /word */
interface SlashToken {
  node: Text;
  start: number;
  end: number;
}

/** 占位提示轮换文案 */
const PLACEHOLDERS = ['询问这个页面…', '输入 / 查看指令'];
/** 光标处的斜杠片段 */
const SLASH = /(?:^|\s)\/([a-z0-9_-]*)$/i;

/** 读取节点的快捷指令 id */
function chipId(node: Node): string | null {
  return node instanceof HTMLElement ? (node.dataset.shortcutId ?? null) : null;
}

/** 深度遍历序列化编辑器内容 */
function serialize(
  root: Node,
  expand: (id: string) => string | undefined,
  out: { display: string; expanded: string; ids: string[] },
): void {
  for (const node of root.childNodes) {
    const id = chipId(node);
    if (id !== null) {
      const shown = node.textContent ?? '';
      out.display += shown;
      out.expanded += expand(id) ?? shown;
      out.ids.push(id);
    } else if (node instanceof Text) {
      out.display += node.data;
      out.expanded += node.data;
    } else if (node instanceof HTMLBRElement) {
      out.display += '\n';
      out.expanded += '\n';
    } else {
      serialize(node, expand, out);
    }
  }
}

/** 编辑器属性 */
export interface EditorProps {
  handle: Ref<EditorHandle>;
  disabled: boolean;
  placeholder?: string;
  /** 空 ↔ 非空 变化，供发送按钮使用 */
  onEmptyChange(empty: boolean): void;
  /** 光标处的 /query（不在斜杠片段时为 null） */
  onSlash(query: string | null): void;
  /** 按键先行处理；true 表示已消费（斜杠菜单） */
  onKey(event: KeyboardEvent<HTMLDivElement>): boolean;
  /** Enter 提交 */
  onSubmit(options: { followUp: boolean }): void;
  /** 空编辑器内按 ↑ */
  onRecall(): void;
  onPasteFiles(files: File[]): void;
}

/** 输入框本体与轮换占位提示 */
export function Editor(props: EditorProps): ReactNode {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const slashRef = useRef<SlashToken | null>(null);
  const composing = useRef(false);
  const [empty, setEmpty] = useState(true);
  /** 上一次空态（避免在 setState 更新器里触发父组件更新） */
  const emptyRef = useRef(true);
  const [hint, setHint] = useState(0);
  const latest = useRef(props);
  latest.current = props;

  /** 判断当前是否为空 */
  const isEmpty = (): boolean => {
    const root = rootRef.current;
    if (root === null) {
      return true;
    }
    return root.querySelector('[data-shortcut-id]') === null && (root.textContent ?? '').trim() === '';
  };

  /** 同步空态与光标处斜杠片段 */
  const sync = (): void => {
    const root = rootRef.current;
    if (root === null) {
      return;
    }
    const nowEmpty = isEmpty();
    if (nowEmpty && root.childNodes.length > 0 && document.activeElement !== root) {
      root.replaceChildren();
    }
    if (emptyRef.current !== nowEmpty) {
      emptyRef.current = nowEmpty;
      setEmpty(nowEmpty);
      latest.current.onEmptyChange(nowEmpty);
    }
    const selection = document.getSelection();
    let token: SlashToken | null = null;
    let query: string | null = null;
    if (selection !== null && selection.isCollapsed && selection.anchorNode instanceof Text) {
      const node = selection.anchorNode;
      if (root.contains(node)) {
        const match = SLASH.exec(node.data.slice(0, selection.anchorOffset));
        if (match !== null) {
          query = match[1];
          token = { node, start: selection.anchorOffset - query.length - 1, end: selection.anchorOffset };
        }
      }
    }
    slashRef.current = token;
    latest.current.onSlash(query);
  };

  /** 光标移到末尾 */
  const caretToEnd = (): void => {
    const root = rootRef.current;
    const selection = document.getSelection();
    if (root === null || selection === null) {
      return;
    }
    const range = document.createRange();
    range.selectNodeContents(root);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  };

  useImperativeHandle(props.handle, () => ({
    focus() {
      rootRef.current?.focus();
    },
    read(expand) {
      const out = { display: '', expanded: '', ids: [] as string[] };
      if (rootRef.current !== null) {
        serialize(rootRef.current, expand, out);
      }
      return { display: out.display.trim(), expanded: out.expanded.trim(), shortcutIds: out.ids };
    },
    setText(text) {
      const root = rootRef.current;
      if (root === null) {
        return;
      }
      root.textContent = text;
      root.focus();
      caretToEnd();
      sync();
    },
    prepend(text) {
      const root = rootRef.current;
      if (root === null) {
        return;
      }
      if (isEmpty()) {
        root.textContent = text;
      } else {
        root.prepend(`${text}\n\n`);
      }
      root.focus();
      caretToEnd();
      sync();
    },
    clear() {
      rootRef.current?.replaceChildren();
      sync();
    },
    resolveSlash(chip) {
      const token = slashRef.current;
      const root = rootRef.current;
      if (token === null || root === null || !root.contains(token.node)) {
        return;
      }
      const range = document.createRange();
      range.setStart(token.node, token.start);
      range.setEnd(token.node, Math.min(token.end, token.node.length));
      range.deleteContents();
      if (chip !== null) {
        const node = document.createElement('span');
        node.className = 'relay-shortcut-chip';
        node.contentEditable = 'false';
        node.dataset.shortcutId = chip.id;
        node.textContent = `/${chip.name}`;
        const space = document.createTextNode(' ');
        range.insertNode(space);
        range.insertNode(node);
        range.setStartAfter(space);
      }
      range.collapse(true);
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      root.focus();
      sync();
    },
  }));

  // 空态下两条提示每三秒轮换一次
  useEffect(() => {
    if (!empty || props.placeholder !== undefined) {
      return;
    }
    const timer = window.setInterval(() => setHint((index) => (index + 1) % PLACEHOLDERS.length), 3000);
    return () => window.clearInterval(timer);
  }, [empty, props.placeholder]);

  // 光标移动（方向键/点击）不会触发输入事件，这里跟随同步
  useEffect(() => {
    const onSelection = (): void => {
      if (document.activeElement === rootRef.current) {
        sync();
      }
    };
    document.addEventListener('selectionchange', onSelection);
    return () => document.removeEventListener('selectionchange', onSelection);
  }, []);

  /** 键盘处理 */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.nativeEvent.isComposing || composing.current) {
      return;
    }
    if (props.onKey(event)) {
      event.preventDefault();
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      props.onSubmit({ followUp: event.ctrlKey });
    } else if (event.key === 'ArrowUp' && isEmpty()) {
      event.preventDefault();
      props.onRecall();
    }
  };

  /** 粘贴图片文件 */
  const onPaste = (event: ClipboardEvent<HTMLDivElement>): void => {
    const files = [...event.clipboardData.files];
    if (files.length === 0) {
      return;
    }
    event.preventDefault();
    props.onPasteFiles(files);
  };

  const placeholder = props.placeholder ?? PLACEHOLDERS[hint];
  return (
    <div className="relay-editor-wrap">
      <div
        ref={rootRef}
        className="relay-editor"
        role="textbox"
        aria-multiline="true"
        aria-label="消息输入"
        aria-disabled={props.disabled}
        contentEditable={props.disabled ? false : 'plaintext-only'}
        suppressContentEditableWarning
        spellCheck={false}
        onInput={sync}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onBlur={sync}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          window.setTimeout(() => {
            composing.current = false;
          }, 0);
        }}
      />
      {empty ? (
        <div key={placeholder} className="relay-editor-placeholder" aria-hidden="true">
          {placeholder}
        </div>
      ) : null}
    </div>
  );
}
