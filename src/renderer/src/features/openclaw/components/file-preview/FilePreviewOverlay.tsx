/**
 * 文件预览浮层
 * 使用 Sheet 组件包装 FilePreviewBody，在侧滑面板中展示文件内容
 */
import styled from 'styled-components';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '../../components/ui/sheet';
import { FileOutlined } from '@ant-design/icons';
import { Color } from '../../../../styles/Color';
import { FilePreviewBody } from './FilePreviewBody';
import type { FilePreviewTarget } from './types';
import type { FilePreviewTarget as StoreFilePreviewTarget } from '../../stores/artifact-panel';

/* Sheet 内容区样式 */
const OverlayContent = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: auto;
`;

/* 文件信息头部 */
const OverlayHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 0;
  border-bottom: 1px solid ${Color.BorderColor};
`;

/* FilePreviewOverlay 属性 */
interface FilePreviewOverlayProps {
  /* 是否打开 */
  open: boolean;
  /* 打开/关闭回调 */
  onOpenChange: (open: boolean) => void;
  /* 文件预览目标 */
  file: FilePreviewTarget;
}

/* 将新类型的 FilePreviewTarget 转为已有 FilePreviewBody 可接受的类型 */
function adaptToStoreTarget(file: FilePreviewTarget): StoreFilePreviewTarget {
  return {
    filePath: file.filePath,
    fileName: file.fileName,
    ext: file.ext,
    mimeType: file.mimeType,
    contentType: file.contentType,
    action: file.action,
    fullContent: file.fullContent,
    edits: file.edits,
    baseline: file.baseline,
  };
}

/* 文件预览浮层组件 */
export function FilePreviewOverlay({
  open,
  onOpenChange,
  file,
}: FilePreviewOverlayProps) {
  /* 适配类型 */
  const adaptedFile = adaptToStoreTarget(file);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right">
        <SheetHeader>
          <SheetTitle>
            <OverlayHeader>
              <FileOutlined
                aria-hidden="true"
                style={{ fontSize: 14, color: Color.TextSecondary }}
              />
              <span>{file.fileName}</span>
            </OverlayHeader>
          </SheetTitle>
        </SheetHeader>
        <OverlayContent>
          <FilePreviewBody
            file={adaptedFile}
            tab="preview"
            canShowDiff={false}
          />
        </OverlayContent>
      </SheetContent>
    </Sheet>
  );
}
