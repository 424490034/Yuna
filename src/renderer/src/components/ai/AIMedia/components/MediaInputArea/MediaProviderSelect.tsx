import React, { useMemo } from 'react';
import { Select } from 'antd';
import type {
  ImageProviderKey,
  MusicProviderKey,
  VideoProviderKey,
} from '../../types';
import {
  IMAGE_PROVIDER_LABEL,
  MUSIC_PROVIDER_LABEL,
  VIDEO_PROVIDER_LABEL,
} from '../../consts/prompts';

type BaseSelectProps = {
  disabled: boolean;
};

type ImageProviderSelectProps = BaseSelectProps & {
  kind: 'image';
  value: ImageProviderKey;
  onChange: (value: ImageProviderKey) => void;
};

type VideoProviderSelectProps = BaseSelectProps & {
  kind: 'video';
  value: VideoProviderKey;
  onChange: (value: VideoProviderKey) => void;
};

type MusicProviderSelectProps = BaseSelectProps & {
  kind: 'music';
  value: MusicProviderKey;
  onChange: (value: MusicProviderKey) => void;
};

type MediaProviderSelectProps =
  | ImageProviderSelectProps
  | VideoProviderSelectProps
  | MusicProviderSelectProps;

export const MediaProviderSelect: React.FC<MediaProviderSelectProps> = (
  props,
) => {
  const options = useMemo(() => {
    if (props.kind === 'image') {
      const labels = IMAGE_PROVIDER_LABEL;
      return (Object.keys(labels) as ImageProviderKey[]).map((k) => ({
        label: labels[k],
        value: k,
      }));
    }

    if (props.kind === 'music') {
      const labels = MUSIC_PROVIDER_LABEL;
      return (Object.keys(labels) as MusicProviderKey[]).map((k) => ({
        label: labels[k],
        value: k,
      }));
    }

    const labels = VIDEO_PROVIDER_LABEL;
    return (Object.keys(labels) as VideoProviderKey[]).map((k) => ({
      label: labels[k],
      value: k,
    }));
  }, [props.kind]);

  const popupContainer = useMemo(() => {
    return (trigger: HTMLElement) => (trigger.parentElement || document.body) as HTMLElement;
  }, []);

  if (props.kind === 'image') {
    return (
      <Select<ImageProviderKey>
        value={props.value}
        options={options}
        style={{ width: 160 }}
        disabled={props.disabled}
        getPopupContainer={popupContainer}
        onChange={props.onChange}
      />
    );
  }

  if (props.kind === 'music') {
    return (
      <Select<MusicProviderKey>
        value={props.value}
        options={options}
        style={{ width: 160 }}
        disabled={props.disabled}
        getPopupContainer={popupContainer}
        onChange={props.onChange}
      />
    );
  }

  return (
    <Select<VideoProviderKey>
      value={props.value}
      options={options}
      style={{ width: 160 }}
      disabled={props.disabled}
      getPopupContainer={popupContainer}
      onChange={props.onChange}
    />
  );
};
