import React, { useCallback, useEffect, useState } from 'react';
import styled from 'styled-components';
import { VideoDesktopColor } from '../../styles/videoDesktopColor';
import { ResourcesType, ResourcesTypeOptions } from './consts/resourcesType';
import { FileDragger } from '../../../../components/FileDragger';
import { DesktopVideoType } from '../../../../consts/video';
import { useMessage } from '../../../../hooks/useMessage';
import { useDesktopMenuConfigContext } from '../../providers/useMenuConfig';
import { DesktopMenuKey } from '../../consts/desktopMenu';
import { useDesktopWallpaperQuery } from '../../apis/list';
import { VideoDesktopList } from './components/VideoDesktopList';
import { VideoPlayListCard } from './components/VideoPlayListCard';
import { useDesktopMediaConfigContext } from '../../providers/useMediaConfig';
import { useFileFolderVerify } from '../../../../apis/fileTools';
import { DesktopImagesType } from '../../../../consts/images';
import { useDesktopGlobalQueryConfigContext } from '../../providers/useGlobalQueryConfig';

export const MediaConfigPage = () => {
  const { globalName } = useDesktopGlobalQueryConfigContext();

  const [{ data, loading }, refresh] = useDesktopWallpaperQuery(globalName);

  const [, folderVerifyFetch] = useFileFolderVerify();

  const { handleEditDesktopMenu, playListData } = useDesktopMenuConfigContext();

  const [tabLeft, setTabLeft] = useState(40);

  const { info, error } = useMessage();

  const { mediaConfigTab, handleUpdateResources } =
    useDesktopMediaConfigContext();

  const [resources, setResources] = useState(mediaConfigTab);

  const handleFolderAdd = useCallback(
    async (files: File[]) => {
      const {
        data: { result },
      } = await folderVerifyFetch({
        data: {
          folderPath: window.electron!.utils.onQueryFilePath(files[0]),
        },
      });
      if (!result) {
        return false;
      }
      handleEditDesktopMenu(DesktopMenuKey.MediaBatchAdd, {
        params: {
          url: window.electron!.utils.onQueryFilePath(files[0]),
        },
      });
      return true;
    },
    [folderVerifyFetch, handleEditDesktopMenu],
  );

  const handleDrop = useCallback(
    async (e: React.DragEvent<HTMLDivElement>) => {
      const files = Array.from(e.dataTransfer.files);
      if (files.length === 1) {
        const result = await handleFolderAdd(files);
        // info 为文件夹添加 停止执行
        if (result) {
          return;
        }
      }
      const videoList = files.filter((item) => {
        const name = item.name;
        const type = name.slice(name.lastIndexOf('.'));

        const result = DesktopVideoType.findIndex((item) => item === type);

        const imageResult = DesktopImagesType.findIndex(
          (item) => item === type,
        );

        return result >= 0 || imageResult >= 0;
      });

      if (files.length !== videoList.length) {
        if (videoList.length === 0) {
          error('未查询到支持设置为壁纸的视频');
          return;
        }
        info(
          '乐享壁纸仅支持mp4/mkv/flv/m4a/wav/webp/awebp/gif/png/jpg,已自动移除不兼容视频/图片',
        );
      }

      handleEditDesktopMenu(DesktopMenuKey.MediaAdd, {
        params: {
          url: window.electron?.utils.onQueryFilePath(files[0]),
        },
      });
    },
    [error, handleEditDesktopMenu, handleFolderAdd, info],
  );

  const handleAdd = useCallback(() => {
    handleEditDesktopMenu(DesktopMenuKey.MediaAdd);
  }, [handleEditDesktopMenu]);

  const handlePageRefresh = useCallback(
    (page?: number, pageSize?: number) => {
      if (page && pageSize) {
        refresh({
          data: {
            page,
            pageSize,
            name: globalName ? globalName : undefined,
            type:
              resources === ResourcesType.Local
                ? ResourcesType.Local
                : undefined,
          },
        });
      } else {
        refresh({
          data: {
            name: globalName ? globalName : undefined,
            type:
              resources === ResourcesType.Local
                ? ResourcesType.Local
                : undefined,
          },
        });
      }
    },
    [globalName, refresh, resources],
  );

  const handleTabCheckout = useCallback(
    (tabKey: ResourcesType) => {
      setResources(tabKey);
      handleUpdateResources(tabKey);

      if (tabKey === ResourcesType.All || tabKey === ResourcesType.Local) {
        refresh({
          data: {
            type:
              tabKey === ResourcesType.Local ? ResourcesType.Local : undefined,
            page: 1,
            pageSize: 30,
            name: globalName ? globalName : undefined,
          },
        });
      }
    },
    [globalName, handleUpdateResources, refresh],
  );

  const handleRefreshTabBorder = useCallback((tabKey: ResourcesType) => {
    const dom = document.querySelector(`#media-${tabKey}`) as HTMLDivElement;

    const elementLeft = dom.getBoundingClientRect().left;

    const parentLeft = dom.offsetParent
      ? (dom.offsetParent as HTMLElement).getBoundingClientRect().left
      : 0;

    const offsetLeft = elementLeft - parentLeft + 15;

    setTabLeft(offsetLeft);
  }, []);
  useEffect(() => {
    if (resources !== mediaConfigTab) {
      handleTabCheckout(mediaConfigTab);
    }
    handleRefreshTabBorder(mediaConfigTab);

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaConfigTab]);
  return (
    <Wrapper>
      <HeaderWrapper>
        <FileDragger
          accept=".flv,.mp4,.m3u8,.mkv,.avi,.jpg,.png,.gif,.awebp,.webp"
          onDrop={handleDrop}
          maxCount={1}
          style={{
            background: VideoDesktopColor.background,
            height: 40,
            cursor: 'pointer',
          }}
        >
          <LocalDragWrapper onDoubleClick={handleAdd}>
            <p>双击此处或拖入图片，视频，网页壁纸文件夹到此处试试(｀・ω・´)</p>
          </LocalDragWrapper>
        </FileDragger>
        <LocalHeadTopWrapper>
          {ResourcesTypeOptions.map((item) => {
            const isSelect = resources === item.value;
            return (
              <div
                onClick={() => handleTabCheckout(item.value)}
                key={item.value}
                className="local-top"
                id={`media-${item.value}`}
              >
                {item.label}
                {ResourcesType.PlayList === item.value
                  ? `(${playListData?.list?.length || 0})`
                  : isSelect
                    ? `(${data?.total || '0'})`
                    : ''}
              </div>
            );
          })}
          <div
            className="lineResources"
            style={{
              left: tabLeft,
            }}
          ></div>
        </LocalHeadTopWrapper>
      </HeaderWrapper>
      {resources === ResourcesType.PlayList ? (
        <VideoPlayListCard />
      ) : (
        <VideoDesktopList
          loading={loading}
          response={data}
          handleRefresh={handlePageRefresh}
        />
      )}
    </Wrapper>
  );
};

const LocalHeadTopWrapper = styled.div`
  width: 100%;
  height: 55px;
  line-height: 55px;
  border-bottom: 1px solid ${VideoDesktopColor.LocalBorder};
  position: relative;
  overflow: hidden;
  color: ${VideoDesktopColor.TitleColor};
  > div {
    height: 100%;
    line-height: 55px;
    font-size: 14px;
    text-align: center;
    cursor: pointer;
    .num-total {
    }
  }

  > div:nth-child(1) {
    margin-left: 25px;
  }

  .local-top {
    float: left;
    width: 150px;
  }

  .lineResources {
    float: right;
    width: 120px;
    height: 2px;
    background-image: linear-gradient(90deg, #009cff 1%, #00faff 97%);
    position: absolute;
    left: 40px;
    bottom: 0;
    transition: all 0.5s;
  }
`;

const LocalDragWrapper = styled.div`
  width: 100%;
  height: 40px;
  border-bottom: 1px solid rgba(78, 155, 195, 0.3);
  p {
    height: 40px;
    line-height: 40px;
    opacity: 0.6;
    font-size: 14px;
    color: #3f97ff;
    text-align: center;
    font-weight: bold;
  }
`;

const HeaderWrapper = styled.div`
  .ant-upload-wrapper .ant-upload-drag {
    background: ${VideoDesktopColor.background};
    height: 40px;
  }
`;

const Wrapper = styled.div`
  overflow: hidden;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  padding-bottom: 20px;
  background: ${VideoDesktopColor.background};
`;
