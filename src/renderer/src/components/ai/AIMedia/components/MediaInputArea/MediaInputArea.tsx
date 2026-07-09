import React, { useCallback, useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { Sender } from '@ant-design/x';
import { Button, Input } from 'antd';
import { ArrowUpOutlined, PaperClipOutlined, StopOutlined } from '@ant-design/icons';
import type {
  ImageProviderKey,
  MusicProviderKey,
  VideoProviderKey,
} from '../../types';
import { useEnhancePrompt } from '../../hooks/useEnhancePrompt';
import { MediaSenderFooter } from './MediaSenderFooter';
import { MediaProviderModelCascader } from './MediaProviderModelCascader';
import { MediaImageAttachmentsHeader } from './MediaImageAttachmentsHeader';
import { useAIMediaModelContext } from '../../providers/aiModel';
import { useAIMediaImageAttachmentsContext } from '../../providers/imageAttachments';
import { supportsAIMediaModelConfig } from '../../consts/modelConfigs';
import { ModelConfigModal } from './ModelConfigModal';

type MediaImageSubmitExtra = {
  imagePaths?: string[];
};

type MediaInputAreaProps =
  | {
      kind: 'image';
      inputValue: string;
      setInputValue: (value: string | ((prev: string) => string)) => void;
      loading: boolean;
      onAbort: () => void;
      onSubmit: (value: string, extra?: MediaImageSubmitExtra) => void;
      provider: ImageProviderKey;
      onProviderChange: (value: ImageProviderKey) => void;
    }
  | {
      kind: 'video';
      inputValue: string;
      setInputValue: (value: string | ((prev: string) => string)) => void;
      loading: boolean;
      onAbort: () => void;
      onSubmit: (value: string, extra?: MediaImageSubmitExtra) => void;
      provider: VideoProviderKey;
      onProviderChange: (value: VideoProviderKey) => void;
    }
  | {
      kind: 'music';
      inputValue: string;
      setInputValue: (value: string | ((prev: string) => string)) => void;
      loading: boolean;
      onAbort: () => void;
      onSubmit: (value: string, lyrics?: string) => void;
      provider: MusicProviderKey;
      onProviderChange: (value: MusicProviderKey) => void;
    };

export const MediaInputArea: React.FC<MediaInputAreaProps> = (props) => {
  const { kind, inputValue, setInputValue, loading, onAbort } = props;
  const trimmedInput = useMemo(() => inputValue.trim(), [inputValue]);
  const { selectedModelId } = useAIMediaModelContext();
  const { attachmentsOpen, setAttachmentsOpen, imagePaths, clearImageAttachments } =
    useAIMediaImageAttachmentsContext();

  const [configModalOpen, setConfigModalOpen] = useState<boolean>(false);
  const [lyricsVisible, setLyricsVisible] = useState<boolean>(false);
  const [lyricsValue, setLyricsValue] = useState<string>('');

  useEffect(() => {
    if (kind === 'music') return;
    setLyricsVisible(false);
    setLyricsValue('');
  }, [kind]);

  const imageProvider = useMemo(
    () => (props.kind === 'image' ? props.provider : undefined),
    [props.kind, props.provider],
  );

  const videoProvider = useMemo(
    () => (props.kind === 'video' ? props.provider : undefined),
    [props.kind, props.provider],
  );

  const supportsImageAttachments = useMemo(() => {
    if (props.kind === 'image') return true;
    if (props.kind === 'video') return props.provider === 'kling' || props.provider === 'veo';
    return false;
  }, [props.kind, props.provider]);

  const activeModelId = useMemo(() => {
    if (kind === 'image') return selectedModelId.image;
    if (kind === 'video') return selectedModelId.video;
    return undefined;
  }, [kind, selectedModelId.image, selectedModelId.video]);

  const activeProvider = useMemo(() => {
    if (props.kind === 'image') return props.provider;
    if (props.kind === 'video') return props.provider;
    return undefined;
  }, [props.kind, props.provider]);

  const modelConfigEnabled = useMemo(() => {
    if (!activeProvider) return false;
    return supportsAIMediaModelConfig(kind, activeProvider);
  }, [activeProvider, kind]);

  const handleOpenModelConfig = useCallback(() => {
    if (!modelConfigEnabled) return;
    setConfigModalOpen(true);
  }, [modelConfigEnabled]);

  const handleCloseModelConfig = useCallback(() => {
    setConfigModalOpen(false);
  }, []);

  useEffect(() => {
    clearImageAttachments();
  }, [activeModelId, clearImageAttachments, imageProvider, kind, videoProvider]);

  const handleToggleLyrics = useCallback(() => {
    setLyricsVisible((prev) => {
      if (prev) {
        setLyricsValue('');
        return false;
      }
      return true;
    });
  }, []);

  const handleLyricsChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) =>
      setLyricsValue(e.target.value),
    [],
  );

  const handleSubmit = useCallback(() => {
    const text = inputValue.trim();
    if (!text) return;
    if (props.kind === 'music') {
      const lyricsText = lyricsValue.trim();
      props.onSubmit(text, lyricsText ? lyricsText : undefined);
    } else if (supportsImageAttachments) {
      const paths = imagePaths.slice(0);
      props.onSubmit(text, paths.length > 0 ? { imagePaths: paths } : undefined);
    } else {
      props.onSubmit(text);
    }
    setInputValue('');
  }, [imagePaths, inputValue, lyricsValue, props, setInputValue, supportsImageAttachments]);

  const { enhanceLoading, handleEnhance } = useEnhancePrompt({
    kind,
    inputValue,
    setInputValue,
    disabled: loading,
  });

  const submitDisabled = useMemo(() => {
    return loading || enhanceLoading || !trimmedInput;
  }, [enhanceLoading, loading, trimmedInput]);

  const handleRightAction = useCallback(() => {
    if (loading) {
      onAbort();
      return;
    }
    handleSubmit();
  }, [handleSubmit, loading, onAbort]);

  const rightActionNode = useMemo(() => {
    if (loading) {
      return (
        <Button type="text" shape="circle" icon={<StopOutlined />} onClick={handleRightAction} />
      );
    }
    return (
      <Button type="primary" shape="circle" icon={<ArrowUpOutlined />} onClick={handleRightAction} disabled={submitDisabled} />
    );
  }, [handleRightAction, loading, submitDisabled]);

  const placeholder = useMemo(() => {
    if (kind === 'image') return '描述你想生成的图片内容';
    if (kind === 'video') return '描述你想生成的视频内容';
    return '描述你想生成的音乐内容';
  }, [kind]);

  const providerNode = useMemo(() => {
    if (props.kind === 'image') {
      return <MediaProviderModelCascader kind="image" provider={props.provider} onProviderChange={props.onProviderChange} disabled={loading} />;
    }
    if (props.kind === 'music') {
      return <MediaProviderModelCascader kind="music" provider={props.provider} onProviderChange={props.onProviderChange} disabled={loading} />;
    }
    return (
      <MediaProviderModelCascader kind="video" provider={props.provider} onProviderChange={props.onProviderChange} disabled={loading} />
    );
  }, [loading, props.kind, props.onProviderChange, props.provider]);

  const maxImageCount = useMemo(() => {
    if (!supportsImageAttachments) return 0;
    if (props.kind === 'image' && props.provider === 'flux') return 8;
    return 1;
  }, [props.kind, props.provider, supportsImageAttachments]);

  const senderHeader = useMemo(() => {
    if (!supportsImageAttachments) return undefined;
    return <MediaImageAttachmentsHeader disabled={loading} maxCount={maxImageCount} />;
  }, [loading, maxImageCount, supportsImageAttachments]);

  const handleToggleImageAttachments = useCallback(() => {
    setAttachmentsOpen(!attachmentsOpen);
  }, [attachmentsOpen, setAttachmentsOpen]);

  const imageAttachmentsToggleNode = useMemo(() => {
    if (!supportsImageAttachments) return null;
    return (
      <Button type="text" icon={<PaperClipOutlined style={{ fontSize: 18 }} />} onClick={handleToggleImageAttachments} disabled={loading} />
    );
  }, [handleToggleImageAttachments, loading, supportsImageAttachments]);

  const lyricsNode = useMemo(() => {
    if (kind !== 'music') return null;
    return <Button onClick={handleToggleLyrics} disabled={loading}>音乐歌词</Button>;
  }, [handleToggleLyrics, kind, loading]);

  const lyricsOverlayNode = useMemo(() => {
    if (kind !== 'music') return null;
    if (!lyricsVisible) return null;
    return (
      <LyricsOverlay>
        <Input.TextArea value={lyricsValue} onChange={handleLyricsChange} placeholder="请输入音乐歌词（可选）" autoSize={{ minRows: 3, maxRows: 8 }} disabled={loading} allowClear />
      </LyricsOverlay>
    );
  }, [handleLyricsChange, kind, loading, lyricsValue, lyricsVisible]);

  const leftExtraNode = useMemo(() => {
    if (supportsImageAttachments) return imageAttachmentsToggleNode;
    return lyricsNode;
  }, [imageAttachmentsToggleNode, lyricsNode, supportsImageAttachments]);

  return (
    <Wrapper>
      <div className="senderWrap">
        {lyricsOverlayNode}
        {activeProvider && (
          <ModelConfigModal
            open={configModalOpen}
            kind={kind}
            provider={activeProvider}
            modelId={activeModelId}
            onCancel={handleCloseModelConfig}
            onOk={handleCloseModelConfig}
          />
        )}
        <Sender
          value={inputValue}
          header={senderHeader}
          onChange={setInputValue}
          onSubmit={handleSubmit}
          onCancel={onAbort}
          loading={loading}
          placeholder={placeholder}
          suffix={false}
          footer={(actionNode) => (
            <MediaSenderFooter
              providerNode={providerNode}
              leftExtraNode={leftExtraNode}
              actionNode={actionNode}
              rightActionNode={rightActionNode}
              loading={loading}
              enhanceLoading={enhanceLoading}
              onEnhance={handleEnhance}
              modelConfigDisabled={!modelConfigEnabled}
              onModelConfigClick={handleOpenModelConfig}
            />
          )}
          className="sender"
        />
      </div>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  padding: 0 16px 16px;
  .senderWrap { width: 100%; max-width: 840px; margin: 0 auto; position: relative; }
  .sender { width: 100%; }
`;

const LyricsOverlay = styled.div`
  position: absolute; left: 0; right: 0; bottom: calc(100% + 8px); z-index: 10;
  padding: 8px; border-radius: 12px; background: #fff;
  border: 1px solid rgba(0, 0, 0, 0.08); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.08);
`;
