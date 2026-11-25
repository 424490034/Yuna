// info 嵌入面板附件适配：复用 yuna 附件落盘/拖拽/图片选择，补齐宿主提示、loading 与无工作区场景
import { useCallback, useMemo, useRef, useState } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { message } from 'antd';
import { useComposerAttachments } from '../../../../packages/ide/src/features/yuna/panelEntry';
import type { ComposerSegment } from '../../../../packages/ide/src/features/yuna/panelEntry';
import type { YunaPanelProps } from './types';

// info 附件 hook 入参类型（从真实契约反推，避免深链 yuna 内部模块）
type ComposerAttachParams = Parameters<typeof useComposerAttachments>[0];
// info MCP 菜单状态常量：嵌入面板 + 菜单不承载 MCP 列表，保持稳定空态满足契约
const EMPTY_MCP_SERVERS: ComposerAttachParams['mcpServers'] = [];
// info MCP 服务器写入空实现
const NOOP_SET_MCP_SERVERS: ComposerAttachParams['setMcpServers'] = () => undefined;
// info MCP 状态写入空实现
const NOOP_SET_MCP_STATUSES: ComposerAttachParams['setMcpStatuses'] = () => undefined;
// info 附件选择失败兜底文案 key
const ATTACH_SAVE_FAILED_KEY = 'composer.attach.saveFailed';

// info 宿主附件能力入参
export interface UseYunaComposerAttachmentsParams {
  // info 翻译函数
  t: YunaPanelProps['t'];
  // info 当前工作区（壁纸等入口可为空）
  workspacePath?: string;
  // info 输入片段写回器（共享 store 动作，引用稳定）
  setComposerSegments: Dispatch<SetStateAction<ComposerSegment[]>>;
  // info 输入区 DOM 引用（落盘后聚焦）
  composerRichHeroRef: RefObject<HTMLDivElement | null>;
  // info 输入区 DOM 引用（落盘后聚焦）
  composerRichBottomRef: RefObject<HTMLDivElement | null>;
  // info 附件错误提示（缺省走 antd message.error，测试可注入）
  flashComposerAttachErr?: (msg: string) => void;
}

// info 宿主附件能力输出
export interface YunaComposerAttachmentApi {
  // info 落盘附件并返回可插入片段
  persistComposerAttachments: YunaPanelProps['sharedComposerProps']['persistComposerAttachments'];
  // info 面板级拖拽落盘并追加片段
  onChatPanelDropFiles: (files: File[]) => Promise<void>;
  // info 图片选择（含 loading 与防重复）
  onPickImages: () => Promise<void>;
  // info 图片选择进行中
  pickingImages: boolean;
}

// info 组装嵌入面板附件能力
export function useYunaComposerAttachments(
  params: UseYunaComposerAttachmentsParams,
): YunaComposerAttachmentApi {
  const {
    t,
    workspacePath,
    setComposerSegments,
    composerRichHeroRef,
    composerRichBottomRef,
    flashComposerAttachErr,
  } = params;

  // info 平台壳（未安装时安全降级，附件调用返回空）
  const shell = useMemo(
    () => (typeof window === 'undefined' ? undefined : window.yunaShell),
    [],
  );
  // info 图片选择进行中（按钮 loading / 防重复）
  const [pickingImages, setPickingImages] = useState(false);
  // info 同步门闩：覆盖同一事件循环内的连续点击
  const pickingImagesRef = useRef(false);
  // info 翻译与提示使用 ref 固定，保持落盘回调引用稳定
  const translateRef = useRef(t);
  translateRef.current = t;

  // info 默认提示：走 antd 全局 message，避免附件失败无反馈
  const defaultFlash = useCallback((text: string): void => {
    void message.error(text);
  }, []);
  // info 提示函数（宿主可注入，测试无需渲染 antd 上下文）
  const flashRef = useRef(flashComposerAttachErr ?? defaultFlash);
  flashRef.current = flashComposerAttachErr ?? defaultFlash;

  // info 真实附件能力：附件写入全局目录，壁纸入口无 workspace 也允许
  const attachments = useComposerAttachments({
    shell,
    workspace: workspacePath ?? null,
    allowWithoutWorkspace: true,
    t,
    flashComposerAttachErr: (text: string) => flashRef.current(text),
    composerRichBottomRef,
    composerRichHeroRef,
    setComposerSegments,
    mcpServers: EMPTY_MCP_SERVERS,
    setMcpServers: NOOP_SET_MCP_SERVERS,
    setMcpStatuses: NOOP_SET_MCP_STATUSES,
    // info MCP 列表由面板浮层控制器负责；此处不触发重复拉取
    plusMenuOpen: false,
  });

  // info 图片选择入口使用 ref 固定，避免回调随附件状态重建
  const pickImagesRef = useRef(attachments.pickComposerImagesFromDialog);
  pickImagesRef.current = attachments.pickComposerImagesFromDialog;
  // info 面板级拖拽入口同样用 ref 固定，避免回调随附件状态重建
  const dropFilesRef = useRef(attachments.onChatPanelDropFiles);
  dropFilesRef.current = attachments.onChatPanelDropFiles;

  // info 面板级拖拽：读取失败（如目录/无权限）给出可见提示而不是未处理异常
  const onChatPanelDropFiles = useCallback(async (files: File[]): Promise<void> => {
    try {
      await dropFilesRef.current(files);
    } catch {
      flashRef.current(translateRef.current(ATTACH_SAVE_FAILED_KEY));
    }
  }, []);

  // info 图片选择：请求期间置 loading 并禁止重复点击，失败给出可见提示
  const onPickImages = useCallback(async (): Promise<void> => {
    if (pickingImagesRef.current) {
      return;
    }
    pickingImagesRef.current = true;
    setPickingImages(true);
    try {
      await pickImagesRef.current();
    } catch {
      flashRef.current(translateRef.current(ATTACH_SAVE_FAILED_KEY));
    } finally {
      pickingImagesRef.current = false;
      setPickingImages(false);
    }
  }, []);

  return {
    persistComposerAttachments: attachments.persistComposerAttachments,
    onChatPanelDropFiles,
    onPickImages,
    pickingImages,
  };
}
