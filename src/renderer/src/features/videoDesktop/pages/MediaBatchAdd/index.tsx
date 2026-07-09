import React, { useCallback, useEffect, useMemo } from 'react';
import { useDesktopMenuConfigContext } from '../../providers/useMenuConfig';
import { useFileScan } from '../../../../apis/fileTools';
import { folderDisposeFormat } from './utils/folderDispose';
import { useBatchVideoScreenshot } from '../../apis/screenshot';
import styled from 'styled-components';
import { VideoDesktopColor } from '../../styles/videoDesktopColor';
import { DesktopMenuKey } from '../../consts/desktopMenu';
import { Button } from 'antd';
import { BatchAddForm } from './components/BatchAddForm';
import { Form } from '../../../../components/Form';
import {
  BatchAddFormFields,
  BatchAddFormValues,
  WallpaperDataValues,
} from './consts/batchAddFormFields';
import { WallpaperTypeKeys } from '../../consts/wallpaperType';

export const MediaBatchAdd = () => {
  const [form] = Form.useForm();

  const [, batchScreenshotFetch] = useBatchVideoScreenshot();

  const [, fileScanFetch] = useFileScan();

  const { handleEditDesktopMenu, params } = useDesktopMenuConfigContext();

  const handleFolderDispose = useCallback(
    async (folderUrl: string) => {
      const {
        data: { files = [] },
      } = await fileScanFetch({
        data: {
          folderPath: folderUrl,
          fileType: '.flv,.mp4,.m3u8,.mkv,.avi,.jpg,.png,.gif,.awebp,.webp',
        },
      });

      const { images, videos } = folderDisposeFormat(files);

      const wallpaperDatas: WallpaperDataValues[] = [];

      if (images.length > 0) {
        images.map((item) => {
          wallpaperDatas.push({
            [BatchAddFormFields.WallpaperPath]: item,
            [BatchAddFormFields.WallpaperPreviewPath]: item,
            [BatchAddFormFields.WallpaperType]: WallpaperTypeKeys.Image,
          });
        });
      }

      if (videos.length > 0) {
        const { data: screenshotList } = await batchScreenshotFetch({
          data: {
            videoPaths: videos,
          },
        });

        screenshotList.map((item) => {
          wallpaperDatas.push({
            [BatchAddFormFields.WallpaperPath]: item.videoPath,
            [BatchAddFormFields.WallpaperPreviewPath]: item.filePath,
            [BatchAddFormFields.WallpaperType]: WallpaperTypeKeys.Video,
          });
        });
      }

      form.setFieldsValue({
        [BatchAddFormFields.WallpaperData]: wallpaperDatas,
      });
    },
    [batchScreenshotFetch, fileScanFetch, form],
  );

  useEffect(() => {
    if (params && params?.url) {
      if (params.url) handleFolderDispose(params.url as string);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const handleBack = useCallback(() => {
    handleEditDesktopMenu(DesktopMenuKey.MediaConfig);
  }, [handleEditDesktopMenu]);

  const handleAddWallpaper = useCallback(() => {
    handleEditDesktopMenu(DesktopMenuKey.MediaAdd);
  }, [handleEditDesktopMenu]);

  const loading = useMemo(() => {
    return false;
  }, []);

  const handleSubmit = useCallback((data: BatchAddFormValues) => {
    return data;
  }, []);
  return (
    <Wrapper>
      <OperaModuleWrapper>
        <BackBtn onClick={handleBack}>
          <span className="back-icon" />
          <span>返回</span>
        </BackBtn>
        <Button
          loading={loading}
          onClick={handleAddWallpaper}
          className="btn opera-1 clear"
        >
          添加单个壁纸
        </Button>
        <Button
          loading={loading}
          className="btn opera-2 clear"
          // onClick={handleSubmit}
        >
          自己使用
        </Button>
      </OperaModuleWrapper>
      <FormWrapper className="win11Scroll">
        <BatchAddForm
          form={form}
          onSubmit={handleSubmit}
          onScanFolder={handleFolderDispose}
        />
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
