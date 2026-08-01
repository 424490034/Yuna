// info 粘贴处理核心逻辑 — 移植自 cherry-studio
// info 处理各种粘贴场景：文本（长文本转文件）、文件/图片、剪贴板图像
// info 支持全局粘贴事件监听与组件级别的粘贴处理函数注册

// info Electron preload 文件 API 类型
interface FileApi {
  get: (path: string) => Promise<FileMetadata>;
  write: (path: string, data: string | Uint8Array) => Promise<void>;
  isDirectory: (path: string) => Promise<boolean>;
  getPathForFile: (file: File) => string;
  createTempFile: (name: string) => Promise<string>;
}

// info 获取 Electron preload 文件 API
function getFileApi(): FileApi {
  return (window as unknown as { api: { file: FileApi } }).api.file;
}

// info 本地类型：文件类型
type FileType = 'image' | 'video' | 'audio' | 'text' | 'document' | 'other';

// info 本地类型：文件元数据
interface FileMetadata {
  id: string;
  name: string;
  origin_name: string;
  path: string;
  size: number;
  ext: string;
  type: FileType;
  created_at: string;
  count: number;
  tokens?: number;
  composerFileKind?: ComposerFileKind;
  fileTokenSourceId?: string;
}

// info Composer 文件来源类型
const COMPOSER_FILE_KIND = {
  PASTED_TEXT: 'pasted-text',
} as const;

type ComposerFileKind = (typeof COMPOSER_FILE_KIND)[keyof typeof COMPOSER_FILE_KIND];

// info 粘贴文本文件元数据（扩展 FileMetadata）
interface PastedTextFileMetadata extends FileMetadata {
  composerFileKind: typeof COMPOSER_FILE_KIND.PASTED_TEXT;
}

// info Composer 附件描述符
interface ComposerAttachment {
  fileTokenSourceId: string;
  path?: string;
  name: string;
  origin_name: string;
  ext: string;
  size: number;
  type: FileType;
  composerFileKind?: ComposerFileKind;
}

// info 长文本粘贴阈值（字符数）
const LONG_TEXT_PASTE_THRESHOLD = 1500;

// info 生成唯一 fileTokenSourceId
function createComposerFileTokenSourceId(): string {
  return `file-token-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

// info 获取文件扩展名（含点号）
function getFileExtension(name: string): string {
  const dotIndex = name.lastIndexOf('.');
  return dotIndex !== -1 ? name.slice(dotIndex).toLowerCase() : '';
}

// info 移除文件扩展名
function removeFileExtension(name: string): string {
  const dotIndex = name.lastIndexOf('.');
  return dotIndex !== -1 ? name.slice(0, dotIndex) : name;
}

// info 检查文件是否被支持
function isSupportedFile(filePath: string, extensionSet: Set<string>): boolean {
  const ext = getFileExtension(filePath);
  return extensionSet.has(ext);
}

// info FileMetadata → ComposerAttachment 转换
function toComposerAttachment(meta: FileMetadata): ComposerAttachment {
  return {
    fileTokenSourceId: meta.fileTokenSourceId ?? createComposerFileTokenSourceId(),
    path: meta.path,
    name: meta.name,
    origin_name: meta.origin_name,
    ext: meta.ext,
    size: meta.size,
    type: meta.type,
    ...(meta.composerFileKind && { composerFileKind: meta.composerFileKind }),
  };
}

// info 组件类型标识
type ComponentType = 'inputbar' | 'messageEditor' | 'TranslatePage' | null;

// info 处理函数类型
type PasteHandler = (event: ClipboardEvent) => Promise<boolean>;

// info 记录最后聚焦的组件
let lastFocusedComponent: ComponentType = 'inputbar';

// info 处理函数存储
const handlers: Record<string, PasteHandler | undefined> = {
  inputbar: undefined,
  messageEditor: undefined,
  TranslatePage: undefined,
};

// info 初始化标志
let isInitialized = false;

// info 处理粘贴事件的通用函数
// info 返回 true 表示已处理粘贴事件，false 表示走默认粘贴行为
export async function handlePaste(
  event: ClipboardEvent,
  supportExts: string[],
  setFiles: (updater: (prevFiles: ComposerAttachment[]) => ComposerAttachment[]) => void,
  setText?: (text: string) => void,
  text?: string,
  resizeTextArea?: () => void,
): Promise<boolean> {
  try {
    // info 优先处理文本粘贴
    const clipboardText = event.clipboardData?.getData('text');
    if (clipboardText) {
      // info 1. 长文本 → 转文件，阻止默认粘贴
      if (clipboardText.length > LONG_TEXT_PASTE_THRESHOLD) {
        event.preventDefault();

        const fileApi = getFileApi();
        const tempFilePath = await fileApi.createTempFile('pasted_text.txt');
        await fileApi.write(tempFilePath, clipboardText);
        const selectedFile = await fileApi.get(tempFilePath);
        if (selectedFile) {
          const pastedTextFile: PastedTextFileMetadata = {
            ...selectedFile,
            origin_name: selectedFile.origin_name,
            composerFileKind: COMPOSER_FILE_KIND.PASTED_TEXT,
          };
          setFiles((prevFiles) => [...prevFiles, toComposerAttachment(pastedTextFile)]);
          if (setText && text) setText(text);
          if (resizeTextArea) setTimeout(() => resizeTextArea(), 50);
        }
        return true;
      }
      // info 短文本走默认粘贴行为
      return false;
    }

    // info 2. 文件/图片粘贴（仅在无文本时处理）
    if (event.clipboardData?.files && event.clipboardData.files.length > 0) {
      event.preventDefault();
      const fileApi = getFileApi();
      const extensionSet = new Set(supportExts);
      try {
        const fileList = Array.from(event.clipboardData.files);
        for (const file of fileList) {
          // info 获取文件路径
          const filePath = fileApi.getPathForFile(file);

          // info 无路径 → 可能是剪贴板中的图像数据
          if (!filePath) {
            if (file.type.startsWith('image/') && supportExts.includes(getFileExtension(file.name))) {
              const tempFilePath = await fileApi.createTempFile(file.name);
              const arrayBuffer = await file.arrayBuffer();
              const uint8Array = new Uint8Array(arrayBuffer);
              await fileApi.write(tempFilePath, uint8Array);
              const selectedFile = await fileApi.get(tempFilePath);
              if (selectedFile) {
                setFiles((prevFiles) => [
                  ...prevFiles,
                  toComposerAttachment({
                    ...selectedFile,
                    origin_name: removeFileExtension(file.name),
                  }),
                ]);
                break;
              }
            }
            continue;
          }

          // info 有路径 → 检查文件类型是否支持
          if (await isSupportedFile(filePath, extensionSet)) {
            const selectedFile = await fileApi.get(filePath);
            if (selectedFile) {
              setFiles((prevFiles) => [...prevFiles, toComposerAttachment(selectedFile)]);
            }
          }
        }
      } catch (error) {
        console.error('pasteHandling handlePaste:', error);
      }
      return true;
    }

    // info 其他情况默认粘贴
    return false;
  } catch (error) {
    console.error('pasteHandling handlePaste error:', error);
    return false;
  }
}

// info 处理拖拽释放事件
export async function handleComposerDrop(
  event: React.DragEvent<HTMLDivElement>,
  supportExts: string[],
  setFiles: (updater: (prevFiles: ComposerAttachment[]) => ComposerAttachment[]) => void,
  onTextDropped?: (text: string) => void,
): Promise<void> {
  // info 优先处理文本拖入
  const droppedText = event.dataTransfer?.getData('text/plain');
  if (droppedText) {
    onTextDropped?.(droppedText);
    return;
  }

  // info 处理文件拖入
  const files = event.dataTransfer?.files;
  if (!files || files.length === 0) return;

  const extensionSet = new Set(supportExts);
  const fileApi = getFileApi();
  const fileList = Array.from(files);
  for (const file of fileList) {
    const filePath = (file as File & { path?: string }).path ?? file.name;
    if (filePath && (await isSupportedFile(filePath, extensionSet))) {
      try {
        const selectedFile = await fileApi.get(filePath);
        if (selectedFile) {
          setFiles((prevFiles) => [...prevFiles, toComposerAttachment(selectedFile)]);
        }
      } catch (error) {
        console.error('handleComposerDrop:', error);
      }
    }
  }
}

// info 设置最后聚焦的组件
export function setLastFocusedComponent(component: ComponentType): void {
  lastFocusedComponent = component;
}

// info 获取最后聚焦的组件
export function getLastFocusedComponent(): ComponentType {
  return lastFocusedComponent;
}

// info 初始化全局粘贴事件监听（应用启动时调用一次）
export function init(): void {
  if (isInitialized) return;

  document.addEventListener('paste', async (event) => {
    await handleGlobalPaste(event);
  });

  isInitialized = true;
}

// info 注册组件的粘贴处理函数
export function registerHandler(
  component: ComponentType,
  handler: PasteHandler,
): () => undefined {
  if (!component) return () => undefined;

  if (!handlers[component] || handlers[component] !== handler) {
    handlers[component] = handler;
  }

  return () => {
    if (handlers[component] === handler) {
      delete handlers[component];
    }
  };
}

// info 移除组件的粘贴处理函数
export function unregisterHandler(
  component: ComponentType,
  handler?: PasteHandler,
): void {
  if (!component || !handlers[component]) return;

  if (handler && handlers[component] !== handler) {
    return;
  }

  delete handlers[component];
}

// info 全局粘贴处理函数，根据最后聚焦的组件路由粘贴事件
async function handleGlobalPaste(event: ClipboardEvent): Promise<boolean> {
  // info 如果活动元素是输入区域，不执行全局处理
  const activeElement = document.activeElement;
  if (
    activeElement &&
    (activeElement.tagName === 'INPUT' ||
      activeElement.tagName === 'TEXTAREA' ||
      activeElement.getAttribute('contenteditable') === 'true')
  ) {
    return false;
  }

  // info 根据最后聚焦的组件调用相应处理程序
  if (lastFocusedComponent && handlers[lastFocusedComponent]) {
    const handler = handlers[lastFocusedComponent];
    if (handler) {
      return await handler(event);
    }
  }

  // info 默认使用 inputbar 处理
  if (handlers.inputbar) {
    const handler = handlers.inputbar;
    if (handler) {
      return await handler(event);
    }
  }

  return false;
}

// info 默认导出
export default {
  handlePaste,
  handleComposerDrop,
  setLastFocusedComponent,
  getLastFocusedComponent,
  init,
  registerHandler,
  unregisterHandler,
};