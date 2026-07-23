/**
 * MarkdownPage - 统一文档编辑器
 *
 * 同时支持 .txt 和 .md 两种文档类型的所见即所得编辑。
 * - .txt: 纯 TipTap WYSIWYG 编辑，保存为纯文本
 * - .md: 通过 tiptap-markdown 双向转换为 WYSIWYG，保存为 Markdown
 * 主题通过 NotepadThemeProvider 注入。
 */
import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import styled from 'styled-components';
import { useEditor, EditorContent, Extension } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from 'tiptap-markdown';
import { Link } from '@tiptap/extension-link';
import { Typography } from '@tiptap/extension-typography';
import { TaskItem } from '@tiptap/extension-task-item';
import { TaskList } from '@tiptap/extension-task-list';
import CharacterCount from '@tiptap/extension-character-count';
import Underline from '@tiptap/extension-underline';
import { Table } from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import ImageExt from '@tiptap/extension-image';
import type { AnyExtension } from '@tiptap/core';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import type { NotepadPageProps } from '../index';
import { OutlinePanel } from './components/OutlinePanel';
import { TableGridPopover } from './components/TableGridPopover';

/** 自动保存防抖延迟（ms） */
const SAVE_DEBOUNCE_MS = 500;

/** 编辑器容器，占满父容器并滚动 */
const EditorContainer = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background-color: ${(props) => props.theme.pageBg};
`;

/** 编辑器工具栏 */
const Toolbar = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px;
  padding: 6px 12px;
  border-bottom: 1px solid ${(props) => props.theme.cardBorder};
  background: ${(props) => props.theme.cardBg};
  flex-shrink: 0;
`;

/** 工具栏按钮 */
const ToolbarButton = styled.button<{ $active?: boolean }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 30px;
  height: 30px;
  padding: 0 6px;
  border: none;
  border-radius: 4px;
  background: ${(props) => (props.$active ? props.theme.editActiveBorder + '22' : 'transparent')};
  color: ${(props) => (props.$active ? props.theme.editActiveBorder : props.theme.textPrimary)};
  font-size: ${FontSize.Small};
  cursor: pointer;
  transition: background 0.15s;

  &:hover {
    background: ${(props) => (props.$active ? props.theme.editActiveBorder + '33' : props.theme.previewHoverBg)};
  }
`;

/** 工具栏分隔线 */
const ToolbarDivider = styled.div`
  width: 1px;
  height: 20px;
  margin: 0 4px;
  background: ${(props) => props.theme.cardBorder};
`;

/** 按钮包装器，用于弹窗定位 */
const BtnWrapper = styled.span`
  position: relative;
  display: inline-flex;
`;

/** 编辑器与目录的主内容区域（横向布局） */
const MainContentArea = styled.div`
  flex: 1;
  display: flex;
  flex-direction: row;
  overflow: hidden;
`;

/** 编辑器内容区域（可滚动） */
const EditorContentArea = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 16px 0;

  /* ── TipTap ProseMirror 核心样式 ── */
  .ProseMirror {
    padding: 0 24px;
    outline: none;
    min-height: calc(100vh - 180px);
    color: ${(props) => props.theme.textPrimary};
    font-size: ${FontSize.Medium};
    line-height: 1.7;

    /* 标题 */
    h1,
    h2,
    h3,
    h4,
    h5,
    h6 {
      margin: 16px 0 8px;
      font-weight: ${FontWeight.Bold};
      color: ${(props) => props.theme.headingText};
      line-height: 1.3;
    }
    h1 {
      font-size: ${FontSize.XXXLarge};
    }
    h2 {
      font-size: ${FontSize.XXLarge};
    }
    h3 {
      font-size: ${FontSize.XLarge};
    }
    h4 {
      font-size: ${FontSize.Large};
    }
    h5,
    h6 {
      font-size: ${FontSize.Medium};
    }

    /* 段落 */
    p {
      margin: 6px 0;
    }

    /* 行内代码 */
    code {
      font-family: 'Consolas', 'Monaco', 'Courier New', monospace;
      font-size: 0.875em;
      background: ${(props) => props.theme.inlineCodeBg};
      color: ${(props) => props.theme.inlineCodeText};
      padding: 2px 6px;
      border-radius: 4px;
    }

    /* 代码块 */
    pre {
      background: ${(props) => props.theme.codeBlockBg};
      border-radius: 6px;
      padding: 14px;
      overflow-x: auto;
      font-size: 0.875em;
      line-height: 1.5;
      margin: 12px 0;
      border: 1px solid ${(props) => props.theme.codeBlockBorder};

      code {
        background: none;
        padding: 0;
        border-radius: 0;
        color: inherit;
        font-size: inherit;
      }
    }

    /* 列表 */
    ul,
    ol {
      padding-left: 24px;
      margin: 6px 0;
    }
    li {
      margin: 2px 0;
    }

    /* 引用块 */
    blockquote {
      margin: 8px 0;
      padding: 4px 16px;
      border-left: 4px solid ${(props) => props.theme.blockquoteBorder};
      color: ${(props) => props.theme.blockquoteText};
      background: ${(props) => props.theme.blockquoteBg};
      border-radius: 0 6px 6px 0;

      p {
        margin: 4px 0;
      }
    }

    /* 分隔线 */
    hr {
      border: none;
      border-top: 1px solid ${(props) => props.theme.hrColor};
      margin: 16px 0;
    }

    /* 链接 */
    a {
      color: ${(props) => props.theme.linkColor};
      text-decoration: none;
      cursor: pointer;
      &:hover {
        text-decoration: underline;
      }
    }

    /* 表格 */
    table {
      border-collapse: collapse;
      width: 100%;
      margin: 12px 0;

      th,
      td {
        border: 1px solid ${(props) => props.theme.tableBorder};
        padding: 8px 12px;
        text-align: left;
        vertical-align: top;
      }
      th {
        background: ${(props) => props.theme.tableHeaderBg};
        font-weight: ${FontWeight.SemiBold};
      }
    }
    tbody tr:nth-child(even) td {
      background: ${(props) => props.theme.tableRowAltBg};
    }
    tbody tr:nth-child(odd) td {
      background: ${(props) => props.theme.tableRowBg};
    }

    /* 图片 */
    img {
      max-width: 100%;
      border-radius: 4px;
    }

    /* 任务列表（Checkbox） */
    ul[data-type='taskList'] {
      list-style: none;
      padding-left: 0;

      li {
        display: flex;
        align-items: flex-start;
        gap: 8px;

        label {
          flex-shrink: 0;
          margin-top: 4px;
          cursor: pointer;

          input[type='checkbox'] {
            cursor: pointer;
            width: 16px;
            height: 16px;
            accent-color: ${(props) => props.theme.linkColor};
          }
        }

        div {
          flex: 1;
        }
      }
    }

    /* 选中态 — 使用系统默认选中色，避免被全局 *::selection 覆盖 */
    &::selection,
    & *::selection {
      background-color: Highlight !important;
      color: HighlightText !important;
    }

    /* 查找高亮匹配 */
    .search-match {
      background-color: rgba(255, 213, 0, 0.45);
      border-radius: 2px;
    }

    /* 查找当前选中的匹配 */
    .search-match::selection {
      background-color: rgba(255, 180, 0, 0.6);
    }
  }
`;

/**
 * MarkdownPage - 统一编辑器组件
 *
 * 根据 docType 切换 Extensions 配置和保存序列化方式：
 * - txt: StarterKit 基础功能，保存为纯文本
 * - markdown: StarterKit + Markdown 扩展，保存为 Markdown
 */
export const MarkdownPage = memo<NotepadPageProps>(function MarkdownPage({
  docType,
  tabId,
  content,
  onContentChange,
  editorRef,
  onSearchResult,
}) {
  /** 保存定时器 ref */
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 是否为 Markdown 模式 */
  const isMarkdown = docType === 'markdown';
  /** 强制渲染计数器，用于同步工具栏按钮激活状态 */
  const [, forceRender] = useState(0);
  /** 目录侧边栏是否展开 */
  const [isOutlineOpen, setIsOutlineOpen] = useState(true);
  /** 表格网格弹窗是否显示 */
  const [showTablePopover, setShowTablePopover] = useState(false);

  /** 查找插件 Key */
  const findPluginKeyRef = useRef(new PluginKey('find'));
  /** 查找装饰集合 ref */
  const decorationSetRef = useRef<DecorationSet>(DecorationSet.empty);
  /** 当前匹配索引 ref */
  const currentMatchIndexRef = useRef(0);
  /** 所有匹配位置列表 ref */
  const matchPositionsRef = useRef<Array<{ from: number; to: number }>>([]);
  /** 上一次查询字符串 ref，用于判断是否需要重新计算匹配 */
  const previousQueryRef = useRef('');
  /** 查找选项 ref */
  const searchOptionsRef = useRef({ caseSensitive: false, wholeWord: false, regex: false });

  /**
   * 查找插件 - 渲染搜索结果高亮装饰
   * 使用 TipTap Extension 包装 ProseMirror Plugin
   */
  const findExtension = useMemo(
    () =>
      Extension.create({
        name: 'find',
        addProseMirrorPlugins() {
          return [
            new Plugin({
              key: findPluginKeyRef.current,
              state: {
                init() {
                  return DecorationSet.empty;
                },
                apply(tr, set) {
                  const meta = tr.getMeta(findPluginKeyRef.current);
                  if (meta !== undefined) {
                    return meta as DecorationSet;
                  }
                  return set.map(tr.mapping, tr.doc);
                },
              },
              props: {
                decorations(state) {
                  return findPluginKeyRef.current.getState(state);
                },
              },
            }),
          ];
        },
      }),
    [],
  );

  /**
   * 根据文档类型构建 Extensions 列表
   * txt: 基础 WYSIWYG（无 Markdown/Typography/Task）
   * markdown: 完整 Markdown WYSIWYG
   */
  const extensions = useMemo<AnyExtension[]>(() => {
    const base = isMarkdown
      ? [
          StarterKit.configure({ heading: { levels: [1, 2, 3, 4, 5, 6] } }),
          Markdown.configure({ linkify: true, transformPastedText: true }),
          Link.configure({ openOnClick: true }),
          Typography,
          TaskList,
          TaskItem.configure({ nested: true }),
          CharacterCount,
          Underline,
          Table.configure({ resizable: true }),
          TableRow,
          TableCell,
          TableHeader,
          ImageExt.configure({ allowBase64: true }),
        ]
      : [
          StarterKit.configure({ heading: { levels: [1, 2, 3, 4, 5, 6] } }),
          Link.configure({ openOnClick: true }),
          Underline,
          Table.configure({ resizable: true }),
          TableRow,
          TableCell,
          TableHeader,
          ImageExt.configure({ allowBase64: true }),
        ];
    return [...base, findExtension];
   }, [isMarkdown, findExtension]);

  /** 创建 TipTap 编辑器实例 */
  const editor = useEditor({
    extensions,
    editorProps: {
      attributes: {
        class: 'ProseMirror',
        spellcheck: 'false',
      },
    },
    /** 编辑器内容变化时触发防抖保存 */
    onUpdate: ({ editor: ed }) => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = setTimeout(() => {
        const updatedContent = isMarkdown
          ? (
              ed.storage as unknown as { markdown: { getMarkdown(): string } }
            ).markdown.getMarkdown()
          : ed.state.doc.textContent;
        onContentChange(tabId, updatedContent);
      }, SAVE_DEBOUNCE_MS);
    },
    /** 选中区变化时触发工具栏按钮重新渲染 */
    onSelectionUpdate: () => {
      forceRender((n) => n + 1);
    },
  });

  /** 根据行列数插入表格 */
  const handleTableInsert = useCallback(
    (rows: number, cols: number) => {
      if (!editor) return;
      editor.chain().focus().insertTable({ rows, cols }).run();
    },
    [editor],
  );

  /** 初始加载时将 content 设置到编辑器，并注册编辑器命令到 ref */
  useEffect(() => {
    if (editor && content) {
      if (editor.isEmpty) {
        editor.commands.setContent(content);
      }
    }
    /** 注册编辑器命令到 ref，供父组件（NotepadContent）调用 */
    if (editor && editorRef) {
      editorRef.current = {
        undo: () => editor.chain().focus().undo().run(),
        redo: () => editor.chain().focus().redo().run(),
        /** 设置查找选项 */
        setSearchOptions: (options) => {
          searchOptionsRef.current = options;
          // 选项变化时重置查询缓存，强制重新计算
          previousQueryRef.current = '';
        },
        /** 查找下一个匹配项 */
        findNext: (query: string) => {
          if (!query.trim()) {
            // 清空查询时清除高亮
            editor.view.dispatch(
              editor.state.tr.setMeta(findPluginKeyRef.current, DecorationSet.empty),
            );
            decorationSetRef.current = DecorationSet.empty;
            matchPositionsRef.current = [];
            currentMatchIndexRef.current = 0;
            previousQueryRef.current = '';
            onSearchResult?.(-1, -1);
            return;
          }

          const doc = editor.state.doc;
          const opts = searchOptionsRef.current;

          // 查询变化时重新计算所有匹配，否则直接使用已缓存的位置
          if (query !== previousQueryRef.current) {
            previousQueryRef.current = query;

            const decorations: Decoration[] = [];
            const positions: Array<{ from: number; to: number }> = [];

            // 构建正则表达式
            const escapedQuery = opts.regex
              ? query
              : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            let flags = 'g';
            if (!opts.caseSensitive) {
              flags += 'i';
            }
            try {
              const regex = new RegExp(escapedQuery, flags);

              doc.descendants((node, pos) => {
                if (node.isText) {
                  const text = node.text || '';
                  let match: RegExpExecArray | null;
                  while ((match = regex.exec(text)) !== null) {
                    const from = pos + match.index;
                    const to = pos + match.index + match[0].length;

                    // 全词匹配：检查边界
                    if (opts.wholeWord) {
                      const before = text[match.index - 1];
                      const after = text[match.index + match[0].length];
                      if (
                        (before && /\w/.test(before)) ||
                        (after && /\w/.test(after))
                      ) {
                        continue;
                      }
                    }

                    decorations.push(
                      Decoration.inline(from, to, { class: 'search-match' }),
                    );
                    positions.push({ from, to });
                  }
                }
                return true;
              });
            } catch {
              // 正则无效时跳过
              onSearchResult?.(-1, 0);
              return;
            }

            matchPositionsRef.current = positions;
            currentMatchIndexRef.current = -1;

            // 高亮所有匹配
            const decoSet =
              positions.length > 0
                ? DecorationSet.create(doc, decorations)
                : DecorationSet.empty;
            decorationSetRef.current = decoSet;
            editor.view.dispatch(
              editor.state.tr.setMeta(findPluginKeyRef.current, decoSet),
            );
          }

          if (matchPositionsRef.current.length > 0) {
            // 计算下一个匹配索引（循环）
            const nextIndex =
              currentMatchIndexRef.current < matchPositionsRef.current.length - 1
                ? currentMatchIndexRef.current + 1
                : 0;
            currentMatchIndexRef.current = nextIndex;

            // 导航到当前匹配
            const { from, to } = matchPositionsRef.current[nextIndex];
            editor.commands.setTextSelection({ from, to });
            editor.commands.scrollIntoView();

            onSearchResult?.(nextIndex, matchPositionsRef.current.length);
          } else {
            // 无匹配时清除高亮
            editor.view.dispatch(
              editor.state.tr.setMeta(findPluginKeyRef.current, DecorationSet.empty),
            );
            decorationSetRef.current = DecorationSet.empty;
            onSearchResult?.(-1, 0);
          }
        },
        /** 查找上一个匹配项 */
        findPrev: (query: string) => {
          if (!query.trim() || matchPositionsRef.current.length === 0) {
            return;
          }

          // 查询变化时重新计算（复用 findNext 逻辑）
          if (query !== previousQueryRef.current) {
            editorRef.current?.findNext(query);
            // findNext 已经将索引设为 0，这里需要修正为最后一个
            if (matchPositionsRef.current.length > 0) {
              currentMatchIndexRef.current = matchPositionsRef.current.length - 1;
              const { from, to } =
                matchPositionsRef.current[currentMatchIndexRef.current];
              editor.commands.setTextSelection({ from, to });
              editor.commands.scrollIntoView();
              onSearchResult?.(
                currentMatchIndexRef.current,
                matchPositionsRef.current.length,
              );
            }
            return;
          }

          const positions = matchPositionsRef.current;
          // 计算上一个匹配索引（循环）
          const prevIndex =
            currentMatchIndexRef.current > 0
              ? currentMatchIndexRef.current - 1
              : positions.length - 1;
          currentMatchIndexRef.current = prevIndex;

          // 导航到当前匹配
          const { from, to } = positions[prevIndex];
          editor.commands.setTextSelection({ from, to });
          editor.commands.scrollIntoView();

          onSearchResult?.(prevIndex, positions.length);
        },
        /** 关闭查找 */
        findClose: () => {
          editor.view.dispatch(
            editor.state.tr.setMeta(findPluginKeyRef.current, DecorationSet.empty),
          );
          decorationSetRef.current = DecorationSet.empty;
          matchPositionsRef.current = [];
          currentMatchIndexRef.current = 0;
          previousQueryRef.current = '';
          searchOptionsRef.current = {
            caseSensitive: false,
            wholeWord: false,
            regex: false,
          };
        },
      };
    }
    /** 组件卸载时清除 ref */
    return () => {
      if (editorRef) {
        editorRef.current = null;
      }
    };
  }, [editor, content, editorRef, onSearchResult]);

  /** 组件卸载时清理定时器 */
  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  /** 工具栏按钮点击：执行编辑器命令 */
  const execCmd = useCallback(
    (cmd: string) => {
      if (!editor) return;
      const chain = editor.chain().focus();
      switch (cmd) {
        case 'bold':
          chain.toggleBold().run();
          break;
        case 'italic':
          chain.toggleItalic().run();
          break;
        case 'underline':
          chain.toggleUnderline().run();
          break;
        case 'strike':
          chain.toggleStrike().run();
          break;
        case 'code':
          chain.toggleCode().run();
          break;
        case 'h1':
          chain.toggleHeading({ level: 1 }).run();
          break;
        case 'h2':
          chain.toggleHeading({ level: 2 }).run();
          break;
        case 'h3':
          chain.toggleHeading({ level: 3 }).run();
          break;
        case 'h4':
          chain.toggleHeading({ level: 4 }).run();
          break;
        case 'h5':
          chain.toggleHeading({ level: 5 }).run();
          break;
        case 'h6':
          chain.toggleHeading({ level: 6 }).run();
          break;
        case 'bulletList':
          chain.toggleBulletList().run();
          break;
        case 'orderedList':
          chain.toggleOrderedList().run();
          break;
        case 'taskList':
          chain.toggleTaskList().run();
          break;
        case 'blockquote':
          chain.toggleBlockquote().run();
          break;
        case 'codeBlock':
          chain.toggleCodeBlock().run();
          break;
        case 'hr':
          chain.setHorizontalRule().run();
          break;
        case 'undo':
          chain.undo().run();
          break;
        case 'redo':
          chain.redo().run();
          break;
        case 'clearMarks':
          chain.clearNodes().unsetAllMarks().run();
          break;
        case 'link': {
          const url = window.prompt('输入链接地址（需包含 https://）');
          if (url) {
            chain.setLink({ href: url }).run();
          }
          break;
        }
        case 'image': {
          const url = window.prompt('输入图片 URL 地址');
          if (url) {
            chain.setImage({ src: url }).run();
          }
          break;
        }
      }
    },
    [editor],
  );

  /** 判断按钮是否激活 */
  const isActive = useCallback(
    (name: string, attrs?: Record<string, unknown>) => {
      return editor ? editor.isActive(name, attrs) : false;
    },
    [editor],
  );

  return (
    <EditorContainer className="ProseMirror-editor">
      <Toolbar>
        {/* 撤销/重做 */}
        <ToolbarButton onClick={() => execCmd('undo')} title="撤销">
          ↩
        </ToolbarButton>
        <ToolbarButton onClick={() => execCmd('redo')} title="重做">
          ↪
        </ToolbarButton>
        <ToolbarDivider />

        {/* 标题 */}
        <ToolbarButton
          $active={isActive('heading', { level: 1 })}
          onClick={() => execCmd('h1')}
          title="标题1"
        >
          H1
        </ToolbarButton>
        <ToolbarButton
          $active={isActive('heading', { level: 2 })}
          onClick={() => execCmd('h2')}
          title="标题2"
        >
          H2
        </ToolbarButton>
        <ToolbarButton
          $active={isActive('heading', { level: 3 })}
          onClick={() => execCmd('h3')}
          title="标题3"
        >
          H3
        </ToolbarButton>
        <ToolbarButton
          $active={isActive('heading', { level: 4 })}
          onClick={() => execCmd('h4')}
          title="标题4"
        >
          H4
        </ToolbarButton>
        <ToolbarButton
          $active={isActive('heading', { level: 5 })}
          onClick={() => execCmd('h5')}
          title="标题5"
        >
          H5
        </ToolbarButton>
        <ToolbarButton
          $active={isActive('heading', { level: 6 })}
          onClick={() => execCmd('h6')}
          title="标题6"
        >
          H6
        </ToolbarButton>
        <ToolbarDivider />

        {/* 文字样式 */}
        <ToolbarButton
          $active={isActive('bold')}
          onClick={() => execCmd('bold')}
          title="加粗"
        >
          <b>B</b>
        </ToolbarButton>
        <ToolbarButton
          $active={isActive('italic')}
          onClick={() => execCmd('italic')}
          title="斜体"
        >
          <i>I</i>
        </ToolbarButton>
        <ToolbarButton
          $active={isActive('underline')}
          onClick={() => execCmd('underline')}
          title="下划线"
        >
          <u>U</u>
        </ToolbarButton>
        <ToolbarButton
          $active={isActive('strike')}
          onClick={() => execCmd('strike')}
          title="删除线"
        >
          <s>S</s>
        </ToolbarButton>
        <ToolbarButton
          $active={isActive('code')}
          onClick={() => execCmd('code')}
          title="行内代码"
        >
          {'</>'}
        </ToolbarButton>
        <ToolbarDivider />

        {/* 列表 */}
        <ToolbarButton
          $active={isActive('bulletList')}
          onClick={() => execCmd('bulletList')}
          title="无序列表"
        >
          ≡
        </ToolbarButton>
        <ToolbarButton
          $active={isActive('orderedList')}
          onClick={() => execCmd('orderedList')}
          title="有序列表"
        >
          #
        </ToolbarButton>
        <ToolbarButton
          $active={isActive('taskList')}
          onClick={() => execCmd('taskList')}
          title="任务列表"
        >
          ☑
        </ToolbarButton>
        <ToolbarDivider />

        {/* 引用/代码块/分割线 */}
        <ToolbarButton
          $active={isActive('blockquote')}
          onClick={() => execCmd('blockquote')}
          title="引用"
        >
          ❝
        </ToolbarButton>
        <ToolbarButton
          $active={isActive('codeBlock')}
          onClick={() => execCmd('codeBlock')}
          title="代码块"
        >
          ⟨⟩
        </ToolbarButton>
        <ToolbarButton onClick={() => execCmd('hr')} title="分割线">
          ―
        </ToolbarButton>
        <ToolbarDivider />

        {/* 链接 / 清除格式 */}
        <ToolbarButton
          $active={isActive('link')}
          onClick={() => execCmd('link')}
          title="添加链接"
        >
          🔗
        </ToolbarButton>
        <ToolbarButton onClick={() => execCmd('clearMarks')} title="清除格式">
          ✕
        </ToolbarButton>
        <ToolbarDivider />

        {/* 表格 */}
        <BtnWrapper>
          <ToolbarButton
            $active={isActive('table')}
            onClick={() => setShowTablePopover((v) => !v)}
            title="插入表格"
          >
            ⊞
          </ToolbarButton>
          {showTablePopover && (
            <TableGridPopover
              onInsert={handleTableInsert}
              onClose={() => setShowTablePopover(false)}
            />
          )}
        </BtnWrapper>
        <ToolbarDivider />

        {/* 图片 */}
        <ToolbarButton onClick={() => execCmd('image')} title="插入图片">
          🖼
        </ToolbarButton>
        <ToolbarDivider />

        {/* 目录侧边栏切换（仅 Markdown 模式） */}
        {isMarkdown && (
          <ToolbarButton
            $active={isOutlineOpen}
            onClick={() => setIsOutlineOpen((v) => !v)}
            title="目录"
            style={{ marginLeft: 'auto' }}
          >
            ☰
          </ToolbarButton>
        )}
      </Toolbar>
      <MainContentArea>
        <EditorContentArea>
          <EditorContent editor={editor} />
        </EditorContentArea>
        {isMarkdown && (
          <OutlinePanel
            editor={editor}
            isOpen={isOutlineOpen}
            onToggle={() => setIsOutlineOpen((v) => !v)}
          />
        )}
      </MainContentArea>
    </EditorContainer>
  );
});
