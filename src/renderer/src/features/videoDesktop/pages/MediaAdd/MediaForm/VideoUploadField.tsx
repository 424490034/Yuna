import React from 'react';
import {
  VideoDesktopFields,
  VideoDesktopValueType,
} from '../../../consts/videoDesktopFields';
import styled from 'styled-components';
import { VideoDesktopColor } from '../../../styles/videoDesktopColor';
import { openSeleteFile } from '../../../../../utils/ipcRenderer';
import { Button, Empty, FormInstance, InputProps, Tooltip } from 'antd';
import { useVideoScreenshot } from '../../../apis/screenshot';

type VideoUploadFieldProps = {
  value?: VideoDesktopValueType;
  onChange?: (data: VideoDesktopValueType) => void;
  isImage?: boolean;
  noUpdateName?: boolean;
  form: FormInstance;
} & Omit<InputProps, 'addonAfter' | 'onChange' | 'value' | 'form'>;

function getFileName(filePath: string) {
  const fileName = filePath.split(/[/\\]/).pop();
  return fileName?.split('.').slice(0, -1).join('.').slice(0, 32);
}

export const VideoUploadField = ({
  value = {} as VideoDesktopValueType,
  accept = 'flv,mp4,m3u8,mkv,avi',
  onChange,
  isImage,
  form,
  noUpdateName = false,
}: VideoUploadFieldProps) => {
  const [{ loading }, getPreview] = useVideoScreenshot();

  // 选择保存位置
  const handleChoosePath = async () => {
    const newPath = await openSeleteFile(
      value[VideoDesktopFields.VideoPath] || '',
      {
        filters: [
          {
            name: accept ? 'file' : 'Images',
            extensions: accept ? accept.split(',') : ['jpg', '.jpeg', 'png'],
          },
        ],
      }
    );
    handleFormChange(newPath);
  };
  // info 设置表单值
  const handleFormChange = async (data: string) => {
    const name = form.getFieldValue(VideoDesktopFields.Name);

    if (isImage) {
      onChange?.({
        [VideoDesktopFields.VideoPath]: data,
        [VideoDesktopFields.VideoPreviewPath]: data,
      });

      return;
    }

    if (data.indexOf('.m3u8') !== -1) {
      onChange?.({
        [VideoDesktopFields.VideoPath]: data,
        [VideoDesktopFields.VideoPreviewPath]: 'img/icon/screenshot.png',
      });
    } else {
      const { data: res } = await getPreview({
        data: {
          videoPath: data,
        },
      });

      onChange?.({
        [VideoDesktopFields.VideoPath]: data,
        [VideoDesktopFields.VideoPreviewPath]: res.filePath,
      });
    }

    if (!name && !noUpdateName) {
      const newName = getFileName(data);

      form.setFieldValue(VideoDesktopFields.Name, newName);
    }
  };

  return (
    <Wrapper>
      <PaperPreview
        onClick={
          !value?.[VideoDesktopFields.VideoPath] ? handleChoosePath : undefined
        }
      >
        {value?.[VideoDesktopFields.VideoPreviewPath] &&
        value?.[VideoDesktopFields.VideoPath].indexOf('.m3u8') === -1 ? (
          <img src={value?.[VideoDesktopFields.VideoPreviewPath]} />
        ) : (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              isImage ? '请选择图片壁纸' : '请选择(m3u8格式视频不支持壁纸)'
            }
          />
        )}
      </PaperPreview>

      <FloatRightWrapper>
        <BtnsWrapper>
          <Tooltip
            title={
              isImage
                ? '图片不建议太大, 影响电脑性能'
                : '视频不建议太大, 影响电脑性能'
            }
          >
            <UpPicture
              loading={loading}
              className="btn-s"
              onClick={handleChoosePath}
            >
              {isImage ? '选择图片' : '选择视频'}
            </UpPicture>
          </Tooltip>
        </BtnsWrapper>
      </FloatRightWrapper>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  padding-bottom: 37px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  &::before {
    display: table;
    content: ' ';
    box-sizing: border-box;
    user-select: none;
  }

  &::after {
    clear: both;
    display: table;
    content: ' ';
    user-select: none;
  }
`;

const PaperPreview = styled.div`
  width: 300px;
  height: 168px;
  border: 1px solid rgba(255, 255, 255, 0.3);
  background: rgba(0, 0, 0, 0.3);
  opacity: 0.8;
  vertical-align: middle;
  float: left;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;

  .ant-empty-description {
    color: ${VideoDesktopColor.TitleColor};
  }

  img {
    width: 100%;
    height: 100%;
  }
`;

const FloatRightWrapper = styled.div`
  height: 168px;
  width: 185px;
  margin-left: 15px;
  text-align: center;
  float: left;
  position: relative;
`;

const BtnsWrapper = styled.div`
  position: absolute;
  bottom: 0;
  left: 0;
  min-width: 185px;
  height: 25px;
  &::before {
    display: table;
    content: ' ';
    box-sizing: border-box;
  }
  &::after {
    clear: both;
    display: table;
    content: ' ';
  }

  .btn-s {
    color: ${VideoDesktopColor.TitleColor};
    min-width: 80px;
    height: 25px;
    line-height: 25px;
    border-radius: 100px;
    cursor: pointer;
    font-size: 12px;
  }
`;

const UpPicture = styled(Button)`
  float: left;
  border: 1px solid rgba(255, 255, 255, 0.7);
  background: rgba(0, 0, 0, 0);
  display: flex;
  align-items: center;

  &:hover {
    border-color: rgba(255, 255, 255, 0.7) !important;
    background: rgba(0, 0, 0, 0) !important;
    color: ${VideoDesktopColor.TitleColor} !important;
  }
`;
