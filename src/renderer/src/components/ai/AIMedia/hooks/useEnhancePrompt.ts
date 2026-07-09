import { useCallback, useMemo } from 'react';
import {
  useAIAudioEnhancePrompt,
  useAIImageEnhancePrompt,
  useAIVideoEnhancePrompt,
} from '../../../../apis/ai/enhancePrompt';
import { useMessage } from '../../../../hooks/useMessage';
import { Storage } from '../../../../utils/storage';

export type EnhancePromptKind = 'image' | 'video' | 'music';

const MUSIC_ENHANCED_TAGS_STORAGE_KEY = 'ai-media:music:enhanced-tags';

type UseEnhancePromptProps = {
  kind: EnhancePromptKind;
  inputValue: string;
  setInputValue: (value: string | ((prev: string) => string)) => void;
  disabled?: boolean;
};

export const useEnhancePrompt = ({
  kind,
  inputValue,
  setInputValue,
  disabled,
}: UseEnhancePromptProps) => {
  const { info, error } = useMessage();

  const [{ loading: enhanceImageLoading }, enhanceImage] =
    useAIImageEnhancePrompt();
  const [{ loading: enhanceVideoLoading }, enhanceVideo] =
    useAIVideoEnhancePrompt();
  const [{ loading: enhanceAudioLoading }, enhanceAudio] =
    useAIAudioEnhancePrompt();

  const enhanceLoading = useMemo(
    () =>
      kind === 'image'
        ? enhanceImageLoading
        : kind === 'video'
          ? enhanceVideoLoading
          : enhanceAudioLoading,
    [enhanceAudioLoading, enhanceImageLoading, enhanceVideoLoading, kind],
  );

  const handleEnhance = useCallback(async () => {
    if (disabled || enhanceLoading) {
      return;
    }

    const text = inputValue.trim();
    if (!text) {
      info('请输入内容');
      return;
    }

    try {
      if (kind === 'image') {
        const resp = (
          await enhanceImage({
            data: {
              input: text,
              options: { language: 'zh' },
            },
          })
        ).data;
        setInputValue(resp.prompt);
        return;
      }

      if (kind === 'video') {
        const resp = (
          await enhanceVideo({
            data: {
              input: text,
              options: { language: 'zh' },
            },
          })
        ).data;
        setInputValue(resp.prompt);
        return;
      }

      const resp = (
        await enhanceAudio({
          data: {
            input: text,
            options: { language: 'zh' },
          },
        })
      ).data;
      setInputValue(resp.prompt);
      Storage.set<string>(MUSIC_ENHANCED_TAGS_STORAGE_KEY, resp.tags ?? '');
    } catch {
      error('提示词增强失败');
    }
  }, [
    disabled,
    enhanceAudio,
    enhanceImage,
    enhanceLoading,
    enhanceVideo,
    error,
    info,
    inputValue,
    kind,
    setInputValue,
  ]);

  return {
    enhanceLoading,
    handleEnhance,
  };
};
