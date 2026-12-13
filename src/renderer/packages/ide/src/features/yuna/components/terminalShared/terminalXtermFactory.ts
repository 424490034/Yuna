import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { WebglAddon } from '@xterm/addon-webgl';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { ProgressAddon } from '@xterm/addon-progress';
import { SerializeAddon } from '@xterm/addon-serialize';

/**
 * xterm 渲染层中立共享层（与 editor/terminalShared 的"设置/快捷键"副本无关）。
 * 职责：统一"全能终端(TerminalWindowSurface)"与"editor 内部终端(PtyTerminalView)"
 * 的 xterm 实例装配，避免渲染 addon 漂移（此前 editor 侧缺失 WebGL/Unicode11 导致 UI 错位）。
 * 入参采用结构化最小类型，不依赖任何一侧的 TerminalAppSettings 副本。
 */

/** xterm 主题色（与两侧 XTermThemeColors 结构一致） */
export type TerminalRenderTheme = {
  background: string;
  foreground: string;
  cursor: string;
  selectionBackground: string;
  black: string;
  brightBlack: string;
};

/** 渲染层消费的设置子集（结构兼容两侧 TerminalAppSettings 全量对象） */
export type TerminalRenderSettings = {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  fontWeightBold: number;
  lineHeight: number;
  cursorBlink: boolean;
  cursorStyle: 'bar' | 'block' | 'underline';
  scrollback: number;
  minimumContrastRatio: number;
  drawBoldTextInBrightColors: boolean;
  scrollOnInput: boolean;
  wordSeparator: string;
  bracketedPaste: boolean;
};

/** 工厂入参 */
export type CreateTerminalInstanceOptions = {
  /** xterm 挂载容器 */
  container: HTMLElement;
  /** 渲染层设置 */
  settings: TerminalRenderSettings;
  /** 主题色 */
  theme: TerminalRenderTheme;
  /** 链接点击回调（由调用方决定打开方式：yuna 内置浏览器 / 外部浏览器），缺省不启用可点击链接 */
  openLink?: (uri: string) => void;
};

/** 装配完成的 xterm 实例集合 */
export type TerminalInstance = {
  term: XTerm;
  fit: FitAddon;
  searchAddon: SearchAddon;
  /**
   * 终端内容序列化（VS Code xtermTerminal.serializeAddon 1:1）：
   * 不传参数 = 整个缓冲区（可见区 + scrollback）；传 startMarker/endMarker 时按行区间裁剪，
   * 行号钳制语义与上游 getRangeAsVT 一致（0..lastLine，end >= start）。
   * 导出/诊断/重启重放消费。
   */
  serialize(opts?: {
    startMarker?: { line: number };
    endMarker?: { line: number };
    skipLastLine?: boolean;
  }): string;
  /** 释放 xterm 与全部 addon */
  dispose(): void;
};

/** 将渲染层主题写入 xterm options */
export function applyTerminalTheme(term: XTerm, theme: TerminalRenderTheme): void {
  term.options.theme = {
    background: theme.background,
    foreground: theme.foreground,
    cursor: theme.cursor,
    cursorAccent: theme.background,
    selectionBackground: theme.selectionBackground,
    black: theme.black,
    brightBlack: theme.brightBlack,
  };
}

/** 将渲染层设置写入 xterm options（fontScale 用于终端缩放） */
export function applyTerminalOptions(
  term: XTerm,
  settings: TerminalRenderSettings,
  fontScale = 1,
): void {
  term.options.fontFamily = settings.fontFamily;
  term.options.fontSize = settings.fontSize * fontScale;
  term.options.fontWeight = settings.fontWeight;
  term.options.fontWeightBold = settings.fontWeightBold;
  term.options.lineHeight = settings.lineHeight;
  term.options.cursorBlink = settings.cursorBlink;
  term.options.cursorStyle = settings.cursorStyle;
  term.options.scrollback = settings.scrollback;
  term.options.minimumContrastRatio = settings.minimumContrastRatio;
  term.options.drawBoldTextInBrightColors = settings.drawBoldTextInBrightColors;
  term.options.scrollOnUserInput = settings.scrollOnInput;
  term.options.wordSeparator = settings.wordSeparator;
  term.options.ignoreBracketedPasteMode = !settings.bracketedPaste;
}

/** 装配 xterm 实例：加载渲染 addon 并挂载到容器 */
export function createTerminalInstance(opts: CreateTerminalInstanceOptions): TerminalInstance {
  const { container, settings, theme, openLink } = opts;

  // 初始化 xterm 并应用主题与设置
  const term = new XTerm({ allowProposedApi: true });
  applyTerminalTheme(term, theme);
  applyTerminalOptions(term, settings);

  // 自适应尺寸 addon
  const fit = new FitAddon();
  term.loadAddon(fit);

  // 终端内文本搜索 addon
  const searchAddon = new SearchAddon({ highlightLimit: 500 });
  term.loadAddon(searchAddon);

  // WebGL 渲染器：box-drawing/block 字符矢量绘制跨 cell 无缝，修复 TUI 边框竖线在格间断裂撕裂；
  // 上下文丢失（GPU 重置/休眠唤醒）时销毁插件回退默认渲染器，初始化失败静默跳过
  try {
    const webglAddon = new WebglAddon();
    webglAddon.onContextLoss(() => {
      webglAddon.dispose();
    });
    term.loadAddon(webglAddon);
  } catch {
    /* WebGL2 不可用时保持默认渲染器 */
  }

  // Unicode11 宽字符标准：CJK/emoji 宽度按该标准计算（activate 仅注册 provider，需显式切 activeVersion）
  term.loadAddon(new Unicode11Addon());
  term.unicode.activeVersion = '11';

  // 终端内链接可点击：打开方式由调用方注入，失败由调用方自行兜底
  if (openLink) {
    term.loadAddon(
      new WebLinksAddon((_event, uri) => {
        openLink(uri);
      }),
    );
  }

  // Windows conpty 进度上报（OSC 9;4）
  term.loadAddon(new ProgressAddon());

  // 终端内容序列化（导出 / 诊断 / 重启重放消费；上游按需懒加载，此处直接常驻）
  const serializeAddon = new SerializeAddon();
  term.loadAddon(serializeAddon);

  // 挂载到容器
  term.open(container);

  return {
    term,
    fit,
    searchAddon,
    serialize(opts) {
      // info 行区间钳制语义与上游 getRangeAsVT 一致（0..lastLine，end >= start）
      const lastLine = term.buffer.active.length - 1;
      if (lastLine < 0) {
        return '';
      }
      if (opts?.startMarker === undefined && opts?.endMarker === undefined) {
        // 默认：整个缓冲区（可见区 + scrollback）
        return serializeAddon.serialize();
      }
      const hasValidEnd = typeof opts.endMarker?.line === 'number';
      const start = clamp(
        typeof opts.startMarker?.line === 'number' && opts.startMarker.line > -1 ? opts.startMarker.line : 0,
        0,
        lastLine,
      );
      let end = hasValidEnd ? (opts.endMarker?.line as number) : lastLine;
      if (opts.skipLastLine && hasValidEnd) {
        end = end - 1;
      }
      end = clamp(Math.max(end, start), start, lastLine);
      return serializeAddon.serialize({ range: { start, end } });
    },
    dispose() {
      term.dispose();
    },
  };
}

/** 数值钳制（上游 getRangeAsVT clamp 等价实现） */
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
