// info 宿主附件适配测试：真实落盘通道、片段追加、失败提示、图片选择 loading 与壁纸无 workspace 场景
import { act, renderHook } from '@testing-library/react';
import { useYunaComposerProps } from '../useYunaComposerProps';
import type { UseYunaComposerPropsParams } from '../useYunaComposerProps';
import { composerSegmentsStore } from '../../../../../packages/ide/src/features/yuna/utils/composerStore';

// info panelEntry 闭包依赖 import.meta.env，测试以真实附件 hook 与纯函数替代
jest.mock('../../../../../packages/ide/src/features/yuna/panelEntry', () => {
  // info 真实 wire 文本序列化器（纯函数）
  const composerSegments = jest.requireActual<
    typeof import('../../../../../packages/ide/src/features/yuna/utils/composerSegments')
  >('../../../../../packages/ide/src/features/yuna/utils/composerSegments');
  // info 真实附件落盘/拖拽 hook
  const attachments = jest.requireActual<
    typeof import('../../../../../packages/ide/src/features/yuna/hooks/useComposerAttachments')
  >('../../../../../packages/ide/src/features/yuna/hooks/useComposerAttachments');
  // info 输入片段 store（真实实现）
  const composerStore = jest.requireActual<
    typeof import('../../../../../packages/ide/src/features/yuna/utils/composerStore')
  >('../../../../../packages/ide/src/features/yuna/utils/composerStore');
  return {
    segmentsToWireText: composerSegments.segmentsToWireText,
    useComposerAttachments: attachments.useComposerAttachments,
    composerSegmentsStore: composerStore.composerSegmentsStore,
  };
});

// info 假壳通道契约
interface MockShell {
  // info 通道调用
  invoke: jest.Mock<Promise<unknown>, [string, ...unknown[]]>;
  // info 拖拽真实路径读取（缺省不提供，走 base64 落盘）
  getPathForFile?: (file: File) => string | null;
}

// info 安装假壳到 window
function installShell(invoke: MockShell['invoke']): void {
  const shell: MockShell = { invoke };
  (window as unknown as { yunaShell: unknown }).yunaShell = shell;
}

// info 卸载假壳，避免跨用例污染
function uninstallShell(): void {
  delete (window as unknown as { yunaShell?: unknown }).yunaShell;
}

// info 构造 host hook 入参（默认壁纸场景：无 workspace）
function buildParams(
  overrides: Partial<UseYunaComposerPropsParams> = {},
): UseYunaComposerPropsParams {
  return {
    t: (key: string) => key,
    isStreaming: false,
    hasConversation: false,
    sendMessage: jest.fn(),
    stopGeneration: jest.fn(),
    hasUsableModel: true,
    hasModelOptions: true,
    modelPillLabel: 'Model 1',
    modelError: null,
    ...overrides,
  };
}

// info 构造非空附件文件
function buildFile(name: string, type: string, content = 'demo'): File {
  return new File([content], name, { type });
}

describe('useYunaComposerProps 附件能力', () => {
  afterEach(() => {
    uninstallShell();
  });

  it('无 workspace 仍调用真实 saveAttachment 通道并追加 file segment（壁纸入口）', async () => {
    // info 附件落盘返回图片元数据
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'workspace:saveAttachment') {
        return {
          ok: true,
          relPath: '.yuna/ide-attachments/1-abc-shot.png',
          imageMeta: {
            mimeType: 'image/png',
            sizeBytes: 12,
            width: 4,
            height: 4,
            sha256: 'sha-1',
          },
        };
      }
      return undefined;
    });
    installShell(invoke);

    // info 无 workspacePath（壁纸入口）
    const flash = jest.fn();
    const { result } = renderHook(() =>
      useYunaComposerProps(buildParams({ workspacePath: undefined, flashComposerAttachErr: flash })),
    );

    await act(async () => {
      await result.current.onChatPanelDropFiles([buildFile('shot.png', 'image/png')]);
    });

    expect(flash).not.toHaveBeenCalledWith('composer.attach.noWorkspace');
    expect(invoke).toHaveBeenCalledWith(
      'workspace:saveAttachment',
      expect.objectContaining({ fileName: 'shot.png' }),
    );
    const fileSegment = composerSegmentsStore.forScope(result.current.composerScope).getMain().find((segment) => segment.kind === 'file');
    expect(fileSegment).toMatchObject({
      kind: 'file',
      path: '.yuna/ide-attachments/1-abc-shot.png',
    });
    // info 图片元数据必须随片段保留（发送时映射为 image_ref）
    expect(fileSegment && 'imageMeta' in fileSegment ? fileSegment.imageMeta : undefined).toEqual({
      mimeType: 'image/png',
      sizeBytes: 12,
      width: 4,
      height: 4,
      sha256: 'sha-1',
    });
  });

  it('落盘失败按错误码提示用户且不追加片段', async () => {
    // info 附件过大失败
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'workspace:saveAttachment') {
        return { ok: false, error: 'too-large' };
      }
      return undefined;
    });
    installShell(invoke);

    // info 失败提示收集器
    const flash = jest.fn();
    const { result } = renderHook(() =>
      useYunaComposerProps(buildParams({ flashComposerAttachErr: flash })),
    );

    let attached: unknown;
    await act(async () => {
      attached = await result.current.sharedComposerProps.persistComposerAttachments([
        buildFile('big.bin', 'application/octet-stream'),
      ]);
    });

    expect(attached).toEqual([]);
    expect(flash).toHaveBeenCalledWith('composer.attach.tooLarge');
    expect(composerSegmentsStore.forScope(result.current.composerScope).getMain()).toEqual([]);
  });

  it('图片选择按钮进入真实 loading 并防重复点击', async () => {
    // info 图片选择挂起，直到测试主动 resolve
    let resolvePick: (value: unknown) => void = () => undefined;
    const invoke = jest.fn((channel: string) => {
      if (channel === 'workspace:pickComposerImages') {
        return new Promise<unknown>((resolve) => {
          resolvePick = resolve;
        });
      }
      return Promise.resolve(undefined);
    });
    installShell(invoke);

    const { result } = renderHook(() => useYunaComposerProps(buildParams()));

    act(() => {
      result.current.sharedComposerProps.onPickImages();
    });
    expect(result.current.sharedComposerProps.pickingImages).toBe(true);

    // info 请求期间重复点击不再发起第二次通道调用
    act(() => {
      result.current.sharedComposerProps.onPickImages();
    });
    expect(invoke).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolvePick({
        ok: true,
        attachments: [{ relPath: '.yuna/ide-attachments/2-img.png' }],
      });
    });

    expect(result.current.sharedComposerProps.pickingImages).toBe(false);
    const fileSegment = composerSegmentsStore.forScope(result.current.composerScope).getMain().find((segment) => segment.kind === 'file');
    expect(fileSegment).toMatchObject({ kind: 'file', path: '.yuna/ide-attachments/2-img.png' });
  });

  it('拖拽落盘异常给出可见提示而不是未处理异常', async () => {
    // info 落盘通道抛错
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'workspace:saveAttachment') {
        throw new Error('io-error');
      }
      return undefined;
    });
    installShell(invoke);

    // info 失败提示收集器
    const flash = jest.fn();
    const { result } = renderHook(() =>
      useYunaComposerProps(buildParams({ flashComposerAttachErr: flash })),
    );

    await act(async () => {
      await result.current.onChatPanelDropFiles([buildFile('a.txt', 'text/plain')]);
    });

    expect(flash).toHaveBeenCalledWith('composer.attach.saveFailed');
  });

  it('未安装平台壳时安全降级（返回空、不崩溃）', async () => {
    // info 不安装 window.yunaShell
    const { result } = renderHook(() => useYunaComposerProps(buildParams()));

    let attached: unknown;
    await act(async () => {
      attached = await result.current.sharedComposerProps.persistComposerAttachments([
        buildFile('a.txt', 'text/plain'),
      ]);
      await result.current.onChatPanelDropFiles([buildFile('a.txt', 'text/plain')]);
      result.current.sharedComposerProps.onPickImages();
    });

    expect(attached).toEqual([]);
    expect(composerSegmentsStore.forScope(result.current.composerScope).getMain()).toEqual([]);
  });
});
