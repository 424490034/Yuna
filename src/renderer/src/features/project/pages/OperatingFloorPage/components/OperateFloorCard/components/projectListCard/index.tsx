import React, { useCallback, useMemo, useState } from 'react';
import { useDebouncedCallback } from 'use-debounce';
import {
  ClearOutlined,
  PlusCircleOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import { useProjectList, useCleanInvalidProjects } from '../../../../../../apis/project';
import { Spinner } from '../../../../../../../../components/Spinner';
import styled from 'styled-components';
import { BasicsCard } from './components/BasicsCard';
import { Col, Pagination, PaginationProps, Row, Tooltip } from 'antd';
import { getTimeOfDay } from '../../../../../../../../utils/time';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { Color } from '../../../../../../../../styles/Color';
import { ControlConfigCard } from '../../../../../../components/ControlConfig';
import { useProjectControl } from '../../../../../../apis/control';
import { useProjectTabConfigContext } from '../../../../../../providers/useTabConfig';
import { OverviewTabKeys, ProjectTabKeys } from '../../../../../../consts/tab';
import { Input } from '../../../../../../../../components/Form';
import { Empty } from 'antd/lib';
import { useMessage } from '../../../../../../../../hooks/useMessage';

const { Search } = Input;

export const ProjectListCard = () => {
  const { updateProjectTabKey } = useProjectTabConfigContext();

  const [{ data: controlData }, refreshControl] = useProjectControl();

  const [{ data, loading }, refetch] = useProjectList();

  // info 一键清理失效项目请求
  const [, cleanInvalidProjects] = useCleanInvalidProjects();

  const { confirm, success } = useMessage();

  // info 清理请求执行中状态
  const [cleaning, setCleaning] = useState<boolean>(false);

  const [filterName, setFilterName] = useState<string>('');

  const projectLists = useMemo(() => {
    if (data?.list) {
      return data?.list;
    }
    return [];
  }, [data?.list]);

  const timeStr = useMemo(() => {
    return getTimeOfDay();
  }, []);

  const handleRefreshControl = useCallback(() => {
    refreshControl();
  }, [refreshControl]);

  const handleToCreateProject = useCallback(() => {
    updateProjectTabKey(ProjectTabKeys.Overview, {
      overviewTabKey: OverviewTabKeys.CreateProject,
    });
  }, [updateProjectTabKey]);

  // info 一键清理路径失效的项目 确认后执行
  const handleCleanInvalidProjects = useDebouncedCallback(
    () => {
      // info 清理执行中禁止重复触发
      if (cleaning) {
        return;
      }

      confirm({
        title: '确定清理失效项目?',
        content: '将删除本地路径与项目路径均已失效的项目，并清空对应项目埋点统计',
        okText: '确定清理',
        okType: 'danger',
        onOk: async () => {
          // info 请求期间强制 loading 防止重复点击
          setCleaning(true);

          try {
            // info 执行清理请求
            const res = await cleanInvalidProjects();

            // info 清理数量 兼容取消请求时响应为空的场景
            const count = res?.data?.count ?? 0;

            // info 存在清理结果时刷新列表
            if (count > 0) {
              success(`已清理 ${count} 个失效项目`);

              refetch();
            } else {
              success('没有发现失效项目');
            }
          } finally {
            setCleaning(false);
          }
        },
      });
    },
    300,
    {
      leading: false,
      trailing: true,
    },
  );

  const onShowSizeChange: PaginationProps['onChange'] = (page, pageSize) => {
    refetch({
      data: {
        page,
        pageSize,
        name: filterName ? filterName : undefined,
      },
    });
  };

  const handleNameFilter = useDebouncedCallback(
    (name: string) => {
      refetch({
        data: {
          page: 1,
          pageSize: data?.pageSize || 20,
          name,
        },
      });
    },
    300,
    {
      leading: false,
      trailing: true,
    },
  );

  return (
    <Wrapper className="win11Scroll">
      <TitleWrapper>
        <Title>{timeStr}好,今天也是元气满满的一天呢!</Title>
        <TitleAction>
          <Search
            value={filterName}
            onPressEnter={() => {
              handleNameFilter(filterName);
            }}
            onChange={(e) => {
              setFilterName(e.target.value);
            }}
            allowClear
            placeholder="按名称搜索"
            onSearch={() => {
              handleNameFilter(filterName);
            }}
            enterButton
            loading={loading}
            onClear={() => {
              setFilterName('');
              handleNameFilter('');
            }}
          />
          <Tooltip title="一键清理失效项目">
            <ClearOutlined
              className="action"
              spin={cleaning}
              onClick={handleCleanInvalidProjects}
            />
          </Tooltip>
          <Tooltip title="刷新">
            <SyncOutlined
              className="action"
              spin={loading}
              onClick={() => refetch()}
            />
          </Tooltip>
          <Tooltip title="新增项目">
            <PlusCircleOutlined
              className="action"
              onClick={handleToCreateProject}
            />
          </Tooltip>
          <ControlConfigCard onRefreshControl={handleRefreshControl} />
        </TitleAction>
      </TitleWrapper>
      <Spinner
        loading={loading}
        style={{
          flex: 1,
        }}
      >
        <StyledRow gutter={16}>
          {projectLists.length > 0 ? (
            projectLists.map((item) => {
              return (
                <Col
                  xs={{ flex: '100%' }}
                  sm={{ flex: '50%' }}
                  md={{ flex: '40%' }}
                  lg={{ flex: '20%' }}
                  xl={{ flex: '10%' }}
                  key={item.id}
                  style={{
                    marginBottom: 12,
                  }}
                >
                  <BasicsCard
                    projectModel={item}
                    controlData={controlData}
                    onRefreshPage={refetch}
                  />
                </Col>
              );
            })
          ) : (
            <EmptyWrapper>
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="暂无项目数据"
              />
            </EmptyWrapper>
          )}
        </StyledRow>
        {!!data?.page && !!data?.pageSize ? (
          <Pagination
            showSizeChanger
            align="end"
            onChange={onShowSizeChange}
            current={+data.page}
            total={data.total}
            pageSize={+data.pageSize}
            showTotal={(total) => `共 ${total} 条`}
          />
        ) : (
          <></>
        )}
      </Spinner>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 100%;
  height: 100%;
  overflow: auto;
  padding: 24px;
  position: relative;
`;

const TitleWrapper = styled.div`
  height: 30px;
  margin-bottom: 12px;
  display: flex;
  justify-content: space-between;
  align-items: center;
`;

const Title = styled.div`
  font-size: ${FontSize.XXLarge};
  font-weight: bold;
  color: ${Color.TextColor};
`;

const TitleAction = styled.div`
  font-size: ${FontSize.XLarge};
  display: flex;
  align-items: center;
  gap: 10px;

  & .action {
    cursor: pointer;
  }
`;

const StyledRow = styled(Row)`
  position: relative;

  z-index: 5;
`;

const EmptyWrapper = styled.div`
  width: 100%;
  height: 300px;
  display: flex;
  align-items: center;
  justify-content: center;
`;
