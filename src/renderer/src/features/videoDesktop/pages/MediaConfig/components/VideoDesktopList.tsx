import React from 'react';
import styled from 'styled-components';
import { VideoDesktopColor } from '../../../styles/videoDesktopColor';
import { VideoDesktopQueryResponse } from '../../../../../../../main/utils/nodeServer/server/desktopWallpaper/list/query';
import { Empty, Pagination, PaginationProps, Row } from 'antd';
import { Spinner } from '../../../../../components/Spinner';
import { VideoDesktopCard } from './VideoDesktopCard';

type VideoDesktopListProps = {
  response?: VideoDesktopQueryResponse;
  handleRefresh: (page?: number, pageSize?: number) => void;
  loading: boolean;
};

export const VideoDesktopList = ({
  response,
  handleRefresh,
  loading,
}: VideoDesktopListProps) => {
  const onShowSizeChange: PaginationProps['onChange'] = (current, pageSize) => {
    handleRefresh(current, pageSize);
  };

  // info 当前页码与每页数量（用于删除后保持当前页）
  const currentPage = Number(response?.page) || 1;
  const currentPageSize = Number(response?.pageSize) || 30;
  // info 当前页是否仅剩一条（删除后需回退上一页）
  const isSoleOnPage = (response?.list?.length ?? 0) <= 1;

  return (
    <>
      <VideoListWrapper>
        {response ? (
          <CardListWrapper className="win11Scroll">
            <Spinner loading={loading}>
              <StyledRow gutter={24}>
                {response.list?.map((item) => {
                  return (
                    <VideoDesktopCard
                      handleRefresh={handleRefresh}
                      key={item.id}
                      data={item}
                      page={currentPage}
                      pageSize={currentPageSize}
                      isSoleOnPage={isSoleOnPage}
                    />
                  );
                })}
              </StyledRow>
            </Spinner>
          </CardListWrapper>
        ) : (
          <EmptyWrapper>
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} />
          </EmptyWrapper>
        )}
        {response && (
          <PaginationWrapper>
            <Pagination
              align="end"
              onChange={onShowSizeChange}
              current={currentPage}
              total={response.total}
              pageSize={currentPageSize}
              showTotal={(total) => `共 ${total} 条`}
              showSizeChanger={false}
            />
          </PaginationWrapper>
        )}
      </VideoListWrapper>
    </>
  );
};

const StyledRow = styled(Row)`
  padding: 24px;
`;

const CardListWrapper = styled.div`
  position: absolute;
  inset: 0;
  overflow-y: auto;
`;

const PaginationWrapper = styled.div`
  background: ${VideoDesktopColor.background};
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: 2;

  .ant-pagination .ant-pagination-item-link,
  .ant-pagination .ant-pagination-total-text {
    color: ${VideoDesktopColor.TitleColor};
  }

  .ant-pagination .ant-pagination-disabled .ant-pagination-item-link {
    color: rgba(255, 255, 255, 0.25);
  }

  .ant-pagination .ant-pagination-item {
    background: rgba(0, 0, 0, 0);
  }

  .ant-pagination .ant-pagination-item a {
    color: ${VideoDesktopColor.TitleColor} !important;
  }
`;

const VideoListWrapper = styled.div`
  flex: 1;
  color: ${VideoDesktopColor.TitleColor};
  min-height: 300px;
  position: relative;
`;

const EmptyWrapper = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;

  .ant-empty-description {
    color: ${VideoDesktopColor.TitleColor};
  }
`;
