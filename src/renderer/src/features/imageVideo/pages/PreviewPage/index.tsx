import React, { useMemo } from 'react';
import { useImageVideoTabConfigContext } from '../../providers/useImageVideoTabConfig';
import { PreviewTypeKeys } from './consts/previewTypes';
import {
  SupportImageTypes,
  SupportMusicTypes,
  SupportVideoTypes,
} from '../../consts/supportType';
import { VideoTypes } from '../../../../consts/video';
import { PreviewImage } from './PreviewImage';
import { PreviewVideo } from './PreviewVideo';
import { PreviewEmpty } from './PreviewEmpty';

export const PreviewPage = () => {
  const { nowFile } = useImageVideoTabConfigContext();

  const compType = useMemo(() => {
    if (!nowFile) {
      return PreviewTypeKeys.Empty;
    }

    const ext = window.electron?.pathDispose.extname(nowFile.path);

    if (SupportVideoTypes.indexOf(ext as VideoTypes) !== -1) {
      return PreviewTypeKeys.Videos;
    }

    if (SupportImageTypes.indexOf(ext as VideoTypes) !== -1) {
      return PreviewTypeKeys.Images;
    }

    if (SupportMusicTypes.indexOf(ext as VideoTypes) !== -1) {
      return PreviewTypeKeys.Audios;
    }

    return PreviewTypeKeys.Empty;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nowFile, nowFile?.path]);

  if (compType === PreviewTypeKeys.Images) {
    return <PreviewImage />;
  }

  if (compType === PreviewTypeKeys.Videos) {
    return <PreviewVideo />;
  }
  if (compType === PreviewTypeKeys.Audios) {
    return <></>;
  }
  return <PreviewEmpty />;
};
