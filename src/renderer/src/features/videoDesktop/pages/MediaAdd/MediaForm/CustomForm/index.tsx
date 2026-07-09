import { FormInstance } from 'antd';
import React from 'react';
import { Form } from '../../../../../../components/Form';
import { VideoDesktopFields } from '../../../../consts/videoDesktopFields';
import { WallpaperTypeKeys } from '../../../../consts/wallpaperType';
import { VideoWallpaperFormGroup } from './VideoWallpaperFormGroup';
import { ImageWallpaperFormGroup } from './ImageWallpaperFormGroup';

type CustomFormProps = {
  form: FormInstance;
};

export const CustomForm = ({ form }: CustomFormProps) => {
  const wallpaperType = Form.useWatch(VideoDesktopFields.WallpaperType, form);

  if (wallpaperType === WallpaperTypeKeys.Image) {
    return <ImageWallpaperFormGroup form={form} />;
  }
  return <VideoWallpaperFormGroup form={form} />;
};
