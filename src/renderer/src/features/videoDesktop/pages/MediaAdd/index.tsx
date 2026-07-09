import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { VideoDesktopColor } from '../../styles/videoDesktopColor';
import styled from 'styled-components';
import { useDesktopMenuConfigContext } from '../../providers/useMenuConfig';
import { DesktopMenuKey } from '../../consts/desktopMenu';
import { Button, Tooltip } from 'antd';
import { Form } from '../../../../components/Form';
import { MediaForm } from './MediaForm';
import {
  useDesktopWallpaperAdd,
  useDesktopWallpaperDetail,
  useDesktopWallpaperEdit,
} from '../../apis/list';
import { useMessage } from '../../../../hooks/useMessage';
import {
  VideoDesktopFields,
  VideoDesktopFormValues,
} from '../../consts/videoDesktopFields';
import { useVideoScreenshot } from '../../apis/screenshot';
import { LocalDesktopKeys } from '../../consts/videoDesktopType';
import { WallpaperTypeKeys } from '../../consts/wallpaperType';
import { isImage } from '../../utils/isImage';

export const MediaAddPage = () => {
  const [form] = Form.useForm();

  const [, getPreview] = useVideoScreenshot();

  const [{ loading: addLoading }, create] = useDesktopWallpaperAdd();

  const [editId, setEditId] = useState<number>();

  const [{ loading: detailLoading }, detail] = useDesktopWallpaperDetail();

  const [{ loading: editLoading }, edit] = useDesktopWallpaperEdit();

  const { success } = useMessage();

  const { handleEditDesktopMenu, params } = useDesktopMenuConfigContext();

  const handleFormPreview = async (data: string) => {
    const isImageResult = isImage(data);

    if (isImageResult) {
      form.setFieldsValue({
        [VideoDesktopFields.WallpaperType]: WallpaperTypeKeys.Image,
        [VideoDesktopFields.ImageData]: {
          [VideoDesktopFields.VideoPath]: data,
          [VideoDesktopFields.VideoPreviewPath]: data,
        },
      });
    } else {
      if (data.indexOf('.m3u8') !== -1) {
        form.setFieldsValue({
          [VideoDesktopFields.WallpaperType]: WallpaperTypeKeys.Video,
          [VideoDesktopFields.VideoData]: {
            [VideoDesktopFields.VideoPath]: data,
            [VideoDesktopFields.VideoPreviewPath]: 'img/icon/screenshot.png',
          },
        });
      } else {
        const { data: res } = await getPreview({
          data: {
            videoPath: data,
          },
        });

        form.setFieldsValue({
          [VideoDesktopFields.WallpaperType]: WallpaperTypeKeys.Video,
          [VideoDesktopFields.VideoData]: {
            [VideoDesktopFields.VideoPath]: data,
            [VideoDesktopFields.VideoPreviewPath]: res.filePath,
          },
        });
      }
    }
  };

  const handleDetailWallpaper = useCallback(
    async (editId: number) => {
      setEditId(+editId);

      const { data: info } = await detail({
        data: {
          id: editId,
        },
      });

      if (info.wallpaperType === WallpaperTypeKeys.Image) {
        form.setFieldsValue({
          ...info,
          [VideoDesktopFields.ImageData]: {
            [VideoDesktopFields.VideoPath]: info.imagePath,
            [VideoDesktopFields.VideoPreviewPath]: info.imagePath,
            [VideoDesktopFields.WallpaperType]: WallpaperTypeKeys.Image,
          },
          [VideoDesktopFields.Type]: LocalDesktopKeys.Local,
          [VideoDesktopFields.Tags]: info.tags ? info.tags.split(',') : '',
        });
      } else {
        form.setFieldsValue({
          ...info,
          [VideoDesktopFields.Type]: LocalDesktopKeys.Local,
          [VideoDesktopFields.Tags]: info.tags ? info.tags.split(',') : '',
          [VideoDesktopFields.VideoData]: {
            [VideoDesktopFields.VideoPath]: info.videoPath,
            [VideoDesktopFields.VideoPreviewPath]: info.videoPreviewPath,
          },
        });
      }
    },
    [detail, form]
  );

  useEffect(() => {
    if (params && (params?.url || params?.editId)) {
      if (params?.url) handleFormPreview(params.url as string);

      if (params?.editId) handleDetailWallpaper(params.editId as number);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const handleBack = useCallback(() => {
    handleEditDesktopMenu(DesktopMenuKey.MediaConfig);
  }, [handleEditDesktopMenu]);

  const handleSubmit = useCallback(async () => {
    form.validateFields().then(async (formValues: VideoDesktopFormValues) => {
      const { videoData, imageData, tags, wallpaperType, ...rest } = formValues;
      if (imageData && wallpaperType === WallpaperTypeKeys.Image) {
        const data = {
          ...rest,
          wallpaperType,
          [VideoDesktopFields.ImagePath]:
            imageData[VideoDesktopFields.VideoPath],
          [VideoDesktopFields.Type]: LocalDesktopKeys.Local,
        };
        if (editId) {
          await edit({
            data: {
              ...data,
              tags,
              id: editId,
            },
          });
        } else {
          await create({
            data: {
              ...data,
              [VideoDesktopFields.Tags]: tags ? tags.join(',') : '',
            },
          });
        }
      } else {
        if (videoData) {
          const data = {
            ...rest,
            wallpaperType,
            [VideoDesktopFields.VideoPath]:
              videoData[VideoDesktopFields.VideoPath],
            [VideoDesktopFields.VideoPreviewPath]:
              videoData[VideoDesktopFields.VideoPreviewPath],
            [VideoDesktopFields.Type]: LocalDesktopKeys.Local,
          };
          if (editId) {
            await edit({
              data: {
                ...data,
                id: editId,
                tags,
              },
            });
          } else {
            await create({
              data: {
                ...data,
                [VideoDesktopFields.Tags]: tags ? tags.join(',') : '',
              },
            });
          }
        }
      }

      success('新增壁纸成功!');
      form.resetFields();
      setEditId(undefined);
      handleEditDesktopMenu(DesktopMenuKey.MediaConfig);
    });
  }, [create, edit, editId, form, handleEditDesktopMenu, success]);

  const loading = useMemo(() => {
    return addLoading || detailLoading || editLoading;
  }, [addLoading, detailLoading, editLoading]);

  const handleBatchAddWallpaper = useCallback(() => {
    handleEditDesktopMenu(DesktopMenuKey.MediaBatchAdd);
  }, [handleEditDesktopMenu]);
  return (
    <Wrapper>
      <OperaModuleWrapper>
        <BackBtn onClick={handleBack}>
          <span className="back-icon" />
          <span>返回</span>
        </BackBtn>
        <Button
          loading={loading}
          onClick={handleBatchAddWallpaper}
          className="btn opera-3 clear"
        >
          批量添加壁纸
        </Button>
        <Button
          loading={loading}
          className="btn opera-1 clear"
          onClick={handleSubmit}
        >
          自己使用
        </Button>
        <Tooltip title="开发中~~~~">
          <Button loading={loading} className="btn opera-2 clear2">
            上传
          </Button>
        </Tooltip>
      </OperaModuleWrapper>
      <FormWrapper className="win11Scroll">
        <MediaForm handleSubmit={handleSubmit} form={form} />
      </FormWrapper>
    </Wrapper>
  );
};

const FormWrapper = styled.div`
  position: absolute;
  top: 30px;
  left: 0;
  right: 0;
  bottom: 0;
`;

const Wrapper = styled.div`
  margin: 30px 60px 0 60px;
  background: ${VideoDesktopColor.background};
  position: relative;
  height: 100%;
`;

const OperaModuleWrapper = styled.div`
  position: relative;
  height: 30px;
  color: ${VideoDesktopColor.TitleColor};
  .btn {
    position: absolute;
    bottom: 0;
    min-width: 90px;
    height: 30px;
    line-height: 30px;
    border-radius: 100px;
    font-size: 14px;
    text-align: center;
    cursor: pointer;
    color: ${VideoDesktopColor.TitleColor};
  }

  .opera-1 {
    right: 125px;
    background: #6e7894;
    &:hover {
      background: linear-gradient(90deg, #009cff 0%, #00bbec 100%);
      color: ${VideoDesktopColor.TitleColor};
    }
  }

  .clear {
    display: flex;
    align-items: center;
    justify-content: center;
    border-color: #6e7894;
    &:hover {
      border-color: #6e7894 !important;
      background: linear-gradient(90deg, #009cff 0%, #00bbec 100%) !important;
      color: ${VideoDesktopColor.TitleColor} !important;
    }
  }

  .clear2 {
    display: flex;
    align-items: center;
    justify-content: center;
    border-color: #6e7894;
    &:hover {
      border-color: #6e7894 !important;
      background: linear-gradient(90deg, #009cff 0%, #00bbec 100%) !important;
      color: ${VideoDesktopColor.TitleColor} !important;
    }
  }

  .opera-2 {
    right: 0;
    background: #6e7894;
    &:hover {
      background: linear-gradient(90deg, #009cff 0%, #00bbec 100%);
      color: ${VideoDesktopColor.TitleColor};
    }
  }
  .opera-3 {
    right: 250px;
    background: #6e7894;
    &:hover {
      background: linear-gradient(90deg, #009cff 0%, #00bbec 100%);
      color: ${VideoDesktopColor.TitleColor};
    }
  }
`;

const BackBtn = styled.div`
  position: absolute;
  left: 0;
  top: 0;
  width: 55px;
  height: 18px;
  line-height: 18px;
  cursor: pointer;

  .back-icon {
    width: 10px;
    margin-right: 8px;
    background: url(img/icon/videoDesktop/lastpage.png) no-repeat center;
  }

  span {
    display: inline-block;
    height: 18px;
    line-height: 18px;
    font-size: 14px;
    vertical-align: middle;
  }
`;
