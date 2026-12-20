import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { PluginFactoryOutlet } from '../../../extensions/PluginSlotOutlet';
import { pluginSlotRegistry } from '../../../extensions/pluginSlotsCore';

/**
 * 消息媒体附件条：消费工具结果的 mediaPath/displayTargets。
 * 字段缺失或无目标时整块不渲染；存在时逐项签发预览地址并交给纯展示层。
 */

import { useI18n } from '../../../i18n/I18nContext';
import { useMediaAttachmentItems, useMediaAttachmentPreview } from '../../../hooks/useMediaAttachment';
import type { MediaAttachmentItem } from '../../../utils/mediaAttachmentCore';
import { MediaAttachmentView } from './MediaAttachmentView';

/** 媒体附件条 props */
export interface AgentMediaAttachmentsProps {
  /** 图片实际来源文件绝对路径 */
  mediaPath?: string;
  /** 结果对应的展示目标列表 */
  displayTargets?: string[];
  /** 图片显示宽（真实字段存在时） */
  width?: number;
  /** 图片显示高（真实字段存在时） */
  height?: number;
  /** 点击文件产物打开预览（缺省仅展示不可点） */
  onOpenFile?: (path: string) => void;
}

/** 单条媒体项：签发预览地址后交给纯展示层 */
function MediaAttachmentItemView({
  item,
  onOpenFile,
}: {
  item: MediaAttachmentItem;
  onOpenFile?: (path: string) => void;
}) {
  const { t } = useI18n();
  const { loading, src, error } = useMediaAttachmentPreview(item);
  return (
    <MediaAttachmentView
      item={item}
      loading={loading}
      src={src}
      error={error}
      onOpenFile={onOpenFile}
      t={t}
    />
  );
}

/** 默认媒体列表；也作为官方 conversation.images.content Factory 的 fallback。 */
function MediaAttachmentFallback({
  items,
  onOpenFile,
}: {
  readonly items: readonly MediaAttachmentItem[];
  readonly onOpenFile?: (path: string) => void;
}) {
  return (
    <div className="ref-msg-media-strip">
      {items.map((item) => (
        <MediaAttachmentItemView key={item.key} item={item} onOpenFile={onOpenFile} />
      ))}
    </div>
  );
}

/** 读取一项现有 IDE 图片预览地址并交给 Factory gallery。 */
function MediaImagePreviewProbe({
  item,
  onReady,
}: {
  readonly item: MediaAttachmentItem;
  readonly onReady: (key: string, src: string) => void;
}) {
  const { src } = useMediaAttachmentPreview(item);
  useEffect(() => {
    if (src) onReady(item.key, src);
  }, [item.key, onReady, src]);
  return null;
}

/** 已签发预览 URL 的官方图片 Factory 出口。 */
function PluginImageFactory({
  items,
  onOpenFile,
}: {
  readonly items: readonly MediaAttachmentItem[];
  readonly onOpenFile?: (path: string) => void;
}) {
  const { t } = useI18n();
  const factoryVersion = useSyncExternalStore(
    pluginSlotRegistry.subscribe,
    pluginSlotRegistry.getVersion,
    pluginSlotRegistry.getVersion,
  );
  const [urls, setUrls] = useState<Record<string, string>>({});
  const imageItems = useMemo(() => items.filter((item) => item.kind === 'image'), [items]);
  const allReady = imageItems.length > 0 && imageItems.every((item) => typeof urls[item.key] === 'string');
  const reportUrl = (key: string, src: string): void => {
    setUrls((previous) => previous[key] === src ? previous : { ...previous, [key]: src });
  };
  const images = useMemo(
    () => imageItems.flatMap((item) => {
      const url = urls[item.key];
      if (!url) return [];
      return [{
        preview: {
          url,
          name: item.label,
          ...(item.width === undefined ? {} : { width: item.width }),
          ...(item.height === undefined ? {} : { height: item.height }),
        },
      }];
    }),
    [imageItems, urls],
  );
  const loadImage = useMemo(() => {
    const load = async (): Promise<string> => '';
    load.peek = (): undefined => undefined;
    return load;
  }, []);
  const fallback = <MediaAttachmentFallback items={items} onOpenFile={onOpenFile} />;
  void factoryVersion;
  if (!pluginSlotRegistry.factory('conversation.images.content')) return fallback;
  return (
    <>
      {imageItems.map((item) => (
        <MediaImagePreviewProbe key={item.key} item={item} onReady={reportUrl} />
      ))}
      {allReady ? (
        <PluginFactoryOutlet
          name="conversation.images.content"
          context={{ threadId: null, workspaceRoot: null, activeWorkflowId: null, t }}
          ownerProps={{ images, loadImage, align: 'start', compact: true }}
          fallback={fallback}
        />
      ) : fallback}
    </>
  );
}

/** 消息媒体附件条：字段缺失或无目标时不渲染任何节点 */
export function AgentMediaAttachments({
  mediaPath,
  displayTargets,
  width,
  height,
  onOpenFile,
}: AgentMediaAttachmentsProps) {
  const items = useMediaAttachmentItems({ mediaPath, displayTargets, width, height });
  if (items.length === 0) {
    return null;
  }
  if (items.every((item) => item.kind === 'image')) {
    return <PluginImageFactory items={items} onOpenFile={onOpenFile} />;
  }
  return <MediaAttachmentFallback items={items} onOpenFile={onOpenFile} />;
}
