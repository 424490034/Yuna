// info ComposerSuggestionExtension — 基于 @tiptap/suggestion 的建议面板扩展
// info 支持 / 命令、@ 模型、# 知识库三种触发字符
// info 每个触发字符使用独立的 Suggestion 插件实例（对齐）
// info 采用 headless render 模式，不创建 DOM，通过 onActiveChange 桥接 React 状态
import { Extension, type Editor, type Range } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import { Suggestion } from '@tiptap/suggestion';
import type {
  SuggestionProps,
  SuggestionKeyDownProps,
} from '@tiptap/suggestion';
import type { QuickPanelItem } from './quickPanel/suggestionItem';

// info 建议面板激活变更回调参数
export interface SuggestionActiveChangeOptions {
  editor: Editor;
  range: Range;
  query: string;
  text: string;
  items: QuickPanelItem[];
  command: (item: QuickPanelItem) => void;
  // info P1: items 回调（用于实时过滤）
  itemsCallback?: (query: string) => Promise<QuickPanelItem[]>;
}

// info 建议项源接口
export interface ComposerSuggestionSource {
  pluginKey: string;
  char: string;
  allowSpaces?: boolean;
  allowedPrefixes?: string[] | null;
  startOfLine?: boolean;
  items: (query: string) => Promise<QuickPanelItem[]>;
  command: (editor: Editor, range: Range, props: QuickPanelItem) => void;
  // info 面板激活变更回调（headless 模式桥接）
  onActiveChange?: (options: SuggestionActiveChangeOptions) => void;
  // info 面板关闭回调
  onExit?: (options: SuggestionActiveChangeOptions) => void;
  // info 键盘事件回调
  onKeyDown?: (props: SuggestionKeyDownProps) => boolean;
}

// info 创建 SuggestionActiveChangeOptions 对象
function createActiveChangeOptions(
  props: SuggestionProps<QuickPanelItem>,
  source?: ComposerSuggestionSource,
): SuggestionActiveChangeOptions {
  return {
    editor: props.editor,
    range: props.range,
    query: props.query,
    text: props.text,
    items: props.items,
    command: props.command,
    itemsCallback: source?.items,
  };
}

// info 检查触发字符前是否有合法边界（空格或行首）
function hasTriggerBoundary(editor: Editor, range: Range): boolean {
  const from = Math.max(0, Math.min(range.from, editor.state.doc.content.size));
  if (from <= 1) return true;
  const before = editor.state.doc.textBetween(
    Math.max(0, from - 1),
    from,
    '\n',
    '',
  );
  return before.length === 0 || /\s/.test(before);
}

// info 创建 headless render 函数
// info 不创建 DOM 元素，通过 onActiveChange 回调桥接到 React 状态
function createSuggestionRender(source: ComposerSuggestionSource) {
  const notifyActiveChange = (
    props: SuggestionProps<QuickPanelItem>,
  ) => {
    source.onActiveChange?.(createActiveChangeOptions(props, source));
  };

  return {
    onStart: notifyActiveChange,
    onUpdate: notifyActiveChange,
    onExit: (props: SuggestionProps<QuickPanelItem>) => {
      source.onExit?.(createActiveChangeOptions(props, source));
    },
    onKeyDown: (props: SuggestionKeyDownProps) =>
      source.onKeyDown?.(props) ?? false,
  };
}

// info 创建多源建议面板扩展（每个触发字符一个独立的 Suggestion 插件实例）
// info P1: 粘贴时抑制 suggestion
const COMPOSER_SUPPRESS_SUGGESTION_META = 'composerSuppressSuggestion';

export function createComposerSuggestionExtension(
  sources: readonly ComposerSuggestionSource[],
) {
  return Extension.create({
    name: 'composerSuggestion',

    addProseMirrorPlugins() {
      return sources.map((source) => {
        return Suggestion<QuickPanelItem>({
          editor: this.editor,
          pluginKey: new PluginKey(source.pluginKey),
          char: source.char,
          allowSpaces: source.allowSpaces ?? false,
          allowedPrefixes: source.allowedPrefixes ?? null,
          startOfLine: source.startOfLine ?? false,
          // info 检查触发字符前是否有合法边界
          allow: ({ editor, range }) => hasTriggerBoundary(editor, range),
          // info P1: 粘贴时抑制 suggestion
          shouldShow: ({ transaction }) =>
            !transaction.getMeta(COMPOSER_SUPPRESS_SUGGESTION_META),
          // info P1: items 异常处理（防止 API 失败导致面板崩溃）
          items: async ({ query }: { query: string }) => {
            try {
              return await source.items(query);
            } catch {
              return [{
                id: `${source.pluginKey}-error`,
                kind: 'command',
                label: '加载失败',
                disabled: true,
                promptText: '',
              }];
            }
          },
          command: ({ editor: cmdEditor, range, props }) => {
            source.command(cmdEditor, range, props);
          },
          // info headless render：不创建 DOM，通过 onActiveChange 桥接
          render: () => createSuggestionRender(source),
        });
      });
    },
  });
}

// info 处理建议项选择：替换触发文本 + 查询为 ComposerTokenNode
function handleSuggestionCommand(
  editor: Editor,
  range: Range,
  props: QuickPanelItem,
): void {
  // info P0: disabled 项不可选中
  if (props.disabled) return;

  // info action 类型：直接执行回调，不插入 token（对应 QuickPanelItem.action 字段语义）
  if (props.kind === 'action' && props.action) {
    props.action({ editor, range });
    return;
  }

  const { kind, label, promptText, id, icon, payload } = props;
  editor
    .chain()
    .focus()
    .deleteRange(range)
    .insertContent([
      {
        type: 'composerToken',
        attrs: {
          id: id || `${kind}-${Date.now()}`,
          kind,
          label,
          icon: icon || undefined,
          promptText: promptText || label,
          payload: payload || undefined,
        },
      },
      { type: 'text', text: ' ' },
    ])
    .run();
}

// info 处理实体引用（@）选择：删除触发范围，插入引用 token 并异步加载 transcript
// info 对齐：先删除触发字符范围，再委托 insertEntityReference 处理
function handleEntityReferenceCommand(
  editor: Editor,
  range: Range,
  props: QuickPanelItem,
  featureType: string,
): void {
  // info 禁用的空状态项不执行操作
  if (props.disabled) return;

  const payload = props.payload as { conversationId?: string; title?: string } | undefined;
  const sessionId = payload?.conversationId;
  const title = payload?.title || props.label;

  if (!sessionId || typeof sessionId !== 'string') return;

  // info 先删除触发字符范围（@ 及查询文本），再插入引用 token
  editor.chain().focus().deleteRange(range).run();

  // info 动态导入避免循环依赖
  void import('./quickPanel/entityReferenceSource').then(({ insertEntityReference }) => {
    insertEntityReference(editor, sessionId, typeof title === 'string' ? title : '', featureType);
  });
}

// info 创建默认的三个建议源（返回工厂函数，接受 onActiveChange 回调注入）
export function createDefaultSuggestionSources(
  onActiveChange?: (source: ComposerSuggestionSource) => (options: SuggestionActiveChangeOptions) => void,
  onExit?: (source: ComposerSuggestionSource) => (options: SuggestionActiveChangeOptions) => void,
  onKeyDown?: (source: ComposerSuggestionSource) => (props: SuggestionKeyDownProps) => boolean,
  featureType?: string,
): ComposerSuggestionSource[] {
  const sources: ComposerSuggestionSource[] = [
    {
      pluginKey: 'composer-slash-suggestion',
      char: '/',
      allowedPrefixes: [' ', '\n', '\t'],
      items: async (query: string) => {
        // info 合并命令模板与本地技能(按来源分组展示)
        const [{ getCommandItems }, { fetchLocalSkillPanelItems }] = await Promise.all([
          import('./quickPanel/commandItems'),
          import('./quickPanel/skillItems'),
        ]);
        const commandItems = getCommandItems(query);
        const skillItems = await fetchLocalSkillPanelItems(query);
        return [...commandItems, ...skillItems];
      },
      command: handleSuggestionCommand,
    },
    {
      pluginKey: 'composer-at-suggestion',
      char: '@',
      allowedPrefixes: [' ', '\n'],
      items: async (query: string) => {
        // info @ 面板：实体引用（对话引用）
        const { getEntityReferenceItems } = await import('./quickPanel/entityReferenceSource');
        return getEntityReferenceItems(query, featureType ?? 'edge');
      },
      command: (editor: Editor, range: Range, props: QuickPanelItem) => {
        handleEntityReferenceCommand(editor, range, props, featureType ?? 'edge');
      },
    },
    {
      pluginKey: 'composer-hash-suggestion',
      char: '#',
      allowedPrefixes: [' ', '\n'],
      items: async (query: string) => {
        // info # 面板：知识库选择
        const { getKnowledgeItems } = await import('./quickPanel/knowledgeBaseSource');
        return getKnowledgeItems(query);
      },
      command: handleSuggestionCommand,
    },
    {
      pluginKey: 'composer-dollar-suggestion',
      char: '$',
      allowedPrefixes: [' ', '\n'],
      items: async (query: string) => {
        // info $ 面板：项目工作区选择
        const { getProjectListItems } = await import('./quickPanel/projectListSource');
        return getProjectListItems(query);
      },
      command: handleSuggestionCommand,
    },
  ];

  if (onActiveChange) {
    for (const source of sources) {
      source.onActiveChange = onActiveChange(source);
    }
  }
  if (onExit) {
    for (const source of sources) {
      source.onExit = onExit(source);
    }
  }
  if (onKeyDown) {
    for (const source of sources) {
      source.onKeyDown = onKeyDown(source);
    }
  }

  return sources;
}