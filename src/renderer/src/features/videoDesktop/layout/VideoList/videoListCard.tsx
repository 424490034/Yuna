import React, { useCallback, useState } from 'react';
import styled, { CSSProperties } from 'styled-components';
import { VideoDesktopColor } from '../../styles/videoDesktopColor';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { IconPack } from '../../../../components/Icon';
import { Check, Close, ListAdd } from '@icon-park/react';
import { Col, Row } from 'antd';
import {
  useWallpaperPlayListAdd,
  useWallpaperPlayListDel,
  useWallpaperPlayListEdit,
} from '../../apis/playList';
import VirtualList from '../../../../components/VList';
import { Spinner } from '../../../../components/Spinner';
import { Empty } from '../../../../components/Empty';
import { VideoPlayCard } from './VideoPlayCard';
import { DesktopVideoPlayListType } from '../../../../../../main/utils/nodeServer/types/desktopWallpaper/desktopVideoPlayList';
import { InitVideoPlayCard } from './initPlayCard';
import { DesktopVideoPlayControlType } from '../../../../../../main/utils/nodeServer/types/desktopWallpaper/desktopVideoPlayControl';
import { useDesktopMenuConfigContext } from '../../providers/useMenuConfig';
import { useWallpaperCheckoutPlayerList } from '../../apis/control';
import { DesktopPlayControlEditPlayerListRequest } from '../../../../../../main/utils/nodeServer/server/desktopWallpaper/control/editPlayerList';

type VideoListCardProps = {
  control: DesktopVideoPlayControlType;
};

export const VideoListCard = ({ control }: VideoListCardProps) => {
  const {
    playListData: data,
    playListLoading: loading,
    handleRefreshPlayList: refresh,
  } = useDesktopMenuConfigContext();

  const [, checkPlayerList] = useWallpaperCheckoutPlayerList();

  const [editId, setEditId] = useState<number>();

  const [, addPlayList] = useWallpaperPlayListAdd();

  const [, editPlayList] = useWallpaperPlayListEdit();

  const [, delPlayList] = useWallpaperPlayListDel();

  const [openAdd, setOpenAdd] = useState<boolean>(false);

  const [playAddName, setPlayAddName] = useState<string>();

  const handleChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const text = e.target.value;
    setPlayAddName(text);
  }, []);

  const handleSuccess = useCallback(async () => {
    if (playAddName) {
      if (editId) {
        await editPlayList({
          data: {
            name: playAddName,
            id: editId,
          },
        });
      } else {
        await addPlayList({
          data: {
            name: playAddName,
          },
        });
      }

      setPlayAddName('');
      setEditId(undefined);
      refresh();
      setOpenAdd(false);
    }
  }, [addPlayList, editId, editPlayList, playAddName, refresh]);

  const handleUpdatePlay = useCallback((data: DesktopVideoPlayListType) => {
    setEditId(data.id);
    setPlayAddName(data.name);
    setOpenAdd(true);
  }, []);

  const handleMoveTop = useCallback(
    async (item: DesktopVideoPlayListType, index: number) => {
      if (data && data?.list?.length > 0) {
        let targetData;
        if (index === 0) {
          targetData = data.list[0];
        } else if (index === data.list.length - 1) {
          targetData = data.list[data.list.length - 1];
        } else {
          targetData = data.list[index];
        }

        await editPlayList({
          data: {
            sort: targetData.sort,
            id: item.id,
          },
        });

        await refresh();
      }
    },
    [data, editPlayList, refresh]
  );

  const handleDelPlay = useCallback(
    async (data: DesktopVideoPlayListType) => {
      await delPlayList({
        data: {
          id: data.id,
        },
      });
      await refresh();
    },
    [delPlayList, refresh]
  );

  const handleCheckPlayerList = useCallback(
    async (data: DesktopPlayControlEditPlayerListRequest) => {
      await checkPlayerList({
        data,
      });
    },
    [checkPlayerList]
  );

  return (
    <PopoverWrapper>
      <PopoverCardWrapper openAdd={openAdd}>
        <Title>
          <div className="flex-1">视频合辑</div>
          <AddIconWrapper>
            <IconPack
              Comp={ListAdd}
              color={VideoDesktopColor.IconColor}
              title="新增合辑"
              onClick={() => setOpenAdd(true)}
            />
          </AddIconWrapper>
        </Title>
        <Spinner loading={loading}>
          <div className="list-content">
            <InitVideoPlayCard
              isPlayer={control.wallpaperPlayerListPattern === 'initPlayer'}
              onCheckPlayerList={handleCheckPlayerList}
            />
            {data && data.list && data.list?.length > 0 ? (
              <VirtualList
                key={`${data.list.length} + DiffVirtualList`}
                height={openAdd ? 250 : 300}
                total={data.list.length}
                estimateRowHeight={50}
                bufferSize={5}
                rowRenderer={(index: number, styleData: CSSProperties) => {
                  const item = data.list?.[index];
                  if (!item) {
                    return <div />;
                  }
                  return (
                    <VideoPlayCard
                      mid={`item-${index}`}
                      style={styleData}
                      key={index}
                      item={item}
                      onUpdatePlay={handleUpdatePlay}
                      onCheckPlayerList={handleCheckPlayerList}
                      isTop={index === 0}
                      isBottom={index === data.list.length - 1}
                      maxLength={data.list.length}
                      onMoveTop={handleMoveTop}
                      index={index}
                      onDelPlay={handleDelPlay}
                      playerTotal={item.wallpaperIds.length}
                      isPlayer={control.wallpaperPlayerListPattern === item.id}
                    />
                  );
                }}
              />
            ) : (
              <Empty title="哎呀,还没有创建合辑呢~" />
            )}
          </div>
        </Spinner>
      </PopoverCardWrapper>
      <ActionWrapper gutter={16} openAdd={openAdd}>
        <Col span={17} className="action-input">
          <div className="container">
            <input
              required
              type="text"
              name="text"
              onChange={handleChange}
              value={playAddName}
              className="input"
              maxLength={10}
            />
            <label className="label">合辑名称</label>
          </div>
        </Col>
        <Col
          span={3}
          className="action-center"
          title="提交"
          style={{
            cursor: !playAddName ? 'no-drop' : 'pointer',
          }}
          onClick={handleSuccess}
        >
          <IconPack Comp={Check} color={VideoDesktopColor.IconColor} />
        </Col>
        <Col
          span={3}
          className="action-center"
          title="退出"
          onClick={() => setOpenAdd(false)}
        >
          <IconPack Comp={Close} color={VideoDesktopColor.IconColor} />
        </Col>
      </ActionWrapper>
    </PopoverWrapper>
  );
};

const ActionWrapper = styled(Row)<{ openAdd: boolean }>`
  height: ${({ openAdd }) => (openAdd ? '50px' : 0)};
  width: 100%;
  opacity: ${({ openAdd }) => (openAdd ? 1 : 0)};
  transition: all 1s;
  align-items: center;
  .action-center {
    height: 30px;
    width: 30px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 0px dashed ${VideoDesktopColor.background};
    transition: all 0.5s;
    cursor: pointer;
    margin-left: 5px;
    &:hover {
      border: 1px dashed ${VideoDesktopColor.borderHover};
      border-radius: 5px;
      transition: all 0.5s;
    }
  }

  .action-input {
    .container {
      display: flex;
      flex-direction: column;
      gap: 7px;
      position: relative;
      color: white;
    }

    .container .label {
      font-size: 15px;
      padding-left: 10px;
      position: absolute;
      top: 10px;
      transition: 0.3s;
      pointer-events: none;
    }

    .input {
      width: 100%;
      height: 45px;
      border: none;
      outline: none;
      padding: 0px 7px;
      border-radius: 6px;
      color: #fff;
      font-size: 15px;
      background-color: transparent;
      box-shadow: 3px 3px 10px rgba(0, 0, 0, 1),
        -1px -1px 6px rgba(255, 255, 255, 0.4);
    }

    .input:focus {
      border: 2px solid transparent;
      color: #fff;
      box-shadow: 3px 3px 10px rgba(0, 0, 0, 1),
        -1px -1px 6px rgba(255, 255, 255, 0.4),
        inset 3px 3px 10px rgba(0, 0, 0, 1),
        inset -1px -1px 6px rgba(255, 255, 255, 0.4);
    }

    .container .input:valid ~ .label,
    .container .input:focus ~ .label {
      transition: 0.3s;
      padding-left: 2px;
      transform: translateY(-35px);
    }

    .container .input:valid,
    .container .input:focus {
      box-shadow: 3px 3px 10px rgba(0, 0, 0, 1),
        -1px -1px 6px rgba(255, 255, 255, 0.4),
        inset 3px 3px 10px rgba(0, 0, 0, 1),
        inset -1px -1px 6px rgba(255, 255, 255, 0.4);
    }
  }
`;

const PopoverWrapper = styled.div`
  color: ${VideoDesktopColor.TitleColor};
  height: 372px;
  width: 350px;
  position: relative;
  align-items: center;
`;

const PopoverCardWrapper = styled.div<{ openAdd: boolean }>`
  width: 100%;
  height: ${({ openAdd }) => (openAdd ? '300px' : '350px')};
  color: ${VideoDesktopColor.TitleColor};
  padding: 0 24px;
  border-radius: 8px;
  transition: all 0.5s;
  cursor: pointer;
  padding-bottom: ${({ openAdd }) => (openAdd ? '50px' : 0)};

  .list-content {
    height: ${({ openAdd }) => (openAdd ? '300px' : '350px')};
    transition: all 0.5s;
    overflow-y: auto;

    .ant-empty-description {
      color: ${VideoDesktopColor.TitleColor};
    }
  }
`;

const Title = styled.div`
  color: ${VideoDesktopColor.TitleColor};
  font-size: ${FontSize.Medium};
  margin-bottom: 12px;
  font-weight: ${FontWeight.Bold};
  display: flex;
  align-items: center;
`;

const AddIconWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
`;
