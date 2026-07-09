import React, { useCallback } from 'react';
import { useDebouncedCallback } from 'use-debounce';
import { useProjectTabConfigContext } from '../../../../../../providers/useTabConfig';
import { useProject, useRemoveProject } from '../../../../../../apis/project';
import { Spinner } from '../../../../../../../../components/Spinner';
import styled from 'styled-components';
import { BasicsInfo } from './components/BasicsInfo';
import { Color } from '../../../../../../../../styles/Color';
import { Empty } from '../../../../../../../../components/Empty';
import { useMessage } from '../../../../../../../../hooks/useMessage';
import { OperateFloorTabKeys } from '../../consts/tab';
import { useProjectControl } from '../../../../../../apis/control';
import { ProjectInfoContent } from './components/Content';
import { useDispatch } from 'react-redux';

export const ProjectInfo = () => {
  const dispatch = useDispatch();

  const [{ data: controlData }] = useProjectControl();

  const { updateOperateFloorTabKey } = useProjectTabConfigContext();

  const { params } = useProjectTabConfigContext();

  const [, removeProject] = useRemoveProject();

  const { confirm } = useMessage();

  const projectId = params.projectId as number;

  const [{ data, loading }, refresh] = useProject(projectId);

  const handleRemove = useDebouncedCallback(
    (id: number) => {
      confirm({
        title: '确定删除该项目?',
        content: '删除项目会同时清空对应项目埋点统计',
        okText: '确定删除',
        okType: 'danger',
        maskClosable: true,
        onOk: async () => {
          await removeProject({
            data: {
              id,
            },
          });

          updateOperateFloorTabKey(OperateFloorTabKeys.ProjectList);
        },
      });
    },
    300,
    {
      leading: false,
      trailing: true,
    }
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent<HTMLDivElement, MouseEvent>) => {
      if (!data) {
        return;
      }
      e.stopPropagation();

      e.preventDefault();

      const dataMenu = e.currentTarget.dataset.menu as string;

      const menuData = {
        top: e.clientY,
        left: e.clientX,
        menu: dataMenu,
        attr: (e.target as HTMLDivElement).attributes,
        dataset: (e.target as HTMLDivElement).dataset,
        projectId: data.id,
      };

      dispatch({
        type: 'MENUSHOW',
        payload: menuData,
      });
    },
    [data, dispatch]
  );
  return (
    <Wrapper onContextMenu={handleContextMenu} data-menu="terminal">
      <Spinner loading={loading}>
        {data && data?.projectName && controlData ? (
          <>
            <BasicsInfo
              projectModel={data}
              loading={loading}
              onRefresh={refresh}
              onRemove={handleRemove}
              controlData={controlData}
            />
            <ProjectInfoContent
              projectModel={data}
              loading={loading}
              onRefresh={refresh}
              controlData={controlData}
            />
          </>
        ) : (
          <Empty
            title="软件出小差了?"
            buttonText="点击刷新"
            onClick={refresh}
          />
        )}
      </Spinner>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 100%;
  height: 100%;
  overflow: auto;
  position: relative;
  background-color: ${Color.White};
`;
