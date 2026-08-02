// info 附件按钮 — 注册文件选择启动器，点击后打开系统文件选择对话框
// info 参考 AttachmentButton 适配

import React, { useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ATTACHMENT_TOOLBAR_MANIFEST } from '../../toolRuntime/toolbarManifests';
import type { ToolLauncherApi } from '../../toolRuntime/types';
import type { ComposerAttachment } from '../../toolRuntime/ComposerToolRuntimeProvider';

// info 附件按钮 Props
interface AttachmentButtonProps {
  // info 启动器 API
  launcher: ToolLauncherApi;
  // info 是否可添加图片文件
  couldAddImageFile: boolean;
  // info 支持的文件扩展名
  extensions: string[];
  // info 当前附件列表
  files: ComposerAttachment[];
  // info 设置附件列表
  setFiles: React.Dispatch<React.SetStateAction<ComposerAttachment[]>>;
  // info 是否禁用
  disabled?: boolean;
}

// info 附件工具运行时组件（Headless）
// info 渲染 null，仅通过 useEffect 注册启动器
export const AttachmentToolRuntime: React.FC<AttachmentButtonProps> = (props) => {
  const { launcher, couldAddImageFile, extensions, files, setFiles, disabled } = props;
  const { t } = useTranslation();
  // info 文件选择输入框引用
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // info 打开文件选择对话框
  const openFileSelectDialog = useCallback(() => {
    // info 创建隐藏的 file input 并触发点击
    let input = fileInputRef.current;
    if (!input) {
      input = document.createElement('input');
      input.type = 'file';
      input.multiple = true;
      input.style.display = 'none';
      document.body.appendChild(input);
      fileInputRef.current = input;
    }

    // info 设置接受的文件类型
    if (extensions.length > 0 && extensions.length <= 20) {
      input.accept = extensions.join(',');
    } else {
      // info 扩展名过多时使用 * 避免选择器卡顿
      input.accept = '*';
    }

    input.onchange = () => {
      const selectedFiles = input?.files;
      if (!selectedFiles || selectedFiles.length === 0) return;

      // info 将 File 对象转换为 ComposerAttachment
      const newAttachments: ComposerAttachment[] = Array.from(selectedFiles).map((file) => {
        const fileId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
        return {
          id: fileId,
          uid: fileId,
          name: file.name,
          size: file.size,
          type: file.type,
        };
      });

      setFiles((prevFiles) => [...prevFiles, ...newAttachments]);
      // info 重置 input 以便重复选择同一文件
      input.value = '';
    };

    input.click();
  }, [extensions, setFiles]);

  // info 清理 file input
  useEffect(() => {
    return () => {
      const input = fileInputRef.current;
      if (input && input.parentNode) {
        input.parentNode.removeChild(input);
      }
      fileInputRef.current = null;
    };
  }, []);

  // info 是否仅支持文档
  const isDocumentOnly = !couldAddImageFile;
  // info 是否有附件
  const hasFiles = files.length > 0;

  // info 注册启动器
  useEffect(() => {
    const disposeLauncher = launcher.registerLaunchers([
      {
        ...ATTACHMENT_TOOLBAR_MANIFEST.toolbar,
        sources: ['popover'] as const,
        label: t('chat.input.upload.attachment'),
        description: '',
        tooltip: isDocumentOnly ? t('chat.input.upload.image_not_supported') : undefined,
        suffix: isDocumentOnly ? t('chat.input.upload.document_only') : undefined,
        active: hasFiles,
        disabled,
        action: ({ inputAdapter }) => {
          openFileSelectDialog();
          // info 恢复输入焦点
          window.requestAnimationFrame(() => inputAdapter?.focus?.());
        },
      },
    ]);

    return () => {
      disposeLauncher();
    };
  }, [couldAddImageFile, disabled, hasFiles, isDocumentOnly, launcher, openFileSelectDialog, t]);

  return null;
};