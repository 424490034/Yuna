import React, { useCallback } from 'react';
import styled from 'styled-components';
import { ProjectModel } from '../../../../../../../../../../../../main/utils/nodeServer/types/project/basicsTypes';
import { IconPack } from '../../../../../../../../../../components/Icon';
import { DeleteFour } from '@icon-park/react';
import { Color } from '../../../../../../../../../../styles/Color';
import { Tooltip } from 'antd';
import { useDebouncedCallback } from 'use-debounce';
import { useRemoveProject } from '../../../../../../../../apis/project';
import { useMessage } from '../../../../../../../../../../hooks/useMessage';
import { ProjectControl } from '../../../../../../../../../../../../main/utils/nodeServer/types/project/controlType';
import { QuickStartConfig } from '../../../../../../../../components/QuickStartConfig';
import { QuickGridLayout } from '../../../../../../../../components/QuickStartConfig/QuickStartConfigDrawer/QuickGridLayout';
import { ProjectEditCard } from '../../../../../../../../components/ProjectEditCard';
import { useDispatch } from 'react-redux';
import { useProjectTabConfigContext } from '../../../../../../../../providers/useTabConfig';
import { OperateFloorTabKeys } from '../../../../consts/tab';

type BasicsCardProps = {
  projectModel: ProjectModel;
  onRefreshPage: () => void;
  controlData?: ProjectControl;
};

export const BasicsCard = ({
  projectModel,
  onRefreshPage,
  controlData,
}: BasicsCardProps) => {
  const { updateOperateFloorTabKey } = useProjectTabConfigContext();

  const dispatch = useDispatch();

  const { confirm } = useMessage();

  const [, removeProject] = useRemoveProject();

  const handleRemoveProject = useDebouncedCallback(
    () => {
      confirm({
        title: '确定删除该项目?',
        content: '删除项目会同时清空对应项目埋点统计',
        okText: '确定删除',
        okType: 'danger',
        maskClosable: true,
        onOk: async () => {
          await removeProject({
            data: {
              id: projectModel.id,
            },
          });

          onRefreshPage();
        },
      });
    },
    300,
    {
      leading: false,
      trailing: true,
    },
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent<HTMLDivElement, MouseEvent>) => {
      e.stopPropagation();

      e.preventDefault();

      const dataMenu = e.currentTarget.dataset.menu as string;

      const data = {
        top: e.clientY,
        left: e.clientX,
        menu: dataMenu,
        attr: (e.target as HTMLDivElement).attributes,
        dataset: (e.target as HTMLDivElement).dataset,
        projectId: projectModel.id,
      };

      dispatch({
        type: 'MENUSHOW',
        payload: data,
      });
    },
    [dispatch, projectModel.id],
  );

  const handleToDetail = useCallback(() => {
    updateOperateFloorTabKey(OperateFloorTabKeys.ProjectInfo, {
      projectId: projectModel.id,
    });
  }, [projectModel.id, updateOperateFloorTabKey]);

  return (
    <Card onContextMenu={handleContextMenu} data-menu="terminal">
      <TopSection>
        <Border>{projectModel.projectType}</Border>
        <Icons>
          <Logo />
          <SocialMedia>
            {/* 快捷启动配置 */}
            <QuickStartConfig
              projectModel={projectModel}
              onRefreshPage={onRefreshPage}
            />
            {/* 编辑 */}
            <ProjectEditCard
              projectModel={projectModel}
              onRefreshPage={onRefreshPage}
            />
            <Tooltip title="删除">
              <span onClick={handleRemoveProject}>
                <IconPack
                  Comp={DeleteFour}
                  theme="filled"
                  size="20"
                  color={Color.Error}
                />
              </span>
            </Tooltip>
          </SocialMedia>
        </Icons>
        <Content className="win11Scroll">
          <QuickGridLayout
            value={projectModel?.quickStartList}
            isDraggable={false}
            controlData={controlData}
            projectModel={projectModel}
            rowHeight={50}
            isAutoHeight
          />
        </Content>
      </TopSection>
      <BottomSection>
        <Title title={projectModel.projectName} onClick={handleToDetail}>
          {projectModel.projectName}
        </Title>
        <Row>
          <Item>
            <BigText>{projectModel.configOrderNum ?? '-'}</BigText>
            <RegularText>配置指令</RegularText>
          </Item>
          <Item>
            <BigText>{projectModel.projectOrderNum ?? '-'}</BigText>
            <RegularText>项目指令</RegularText>
          </Item>
          <Item>
            <BigText>{projectModel.startTrackNum ?? '-'}</BigText>
            <RegularText>今日调用</RegularText>
          </Item>
        </Row>
      </BottomSection>
    </Card>
  );
};

const Card = styled.div`
  width: 230px;
  border-radius: 20px;
  background: #1b233d;
  padding: 5px;
  overflow: hidden;
  box-shadow: rgba(100, 100, 111, 0.2) 0px 7px 20px 0px;
  transition: transform 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275);

  &:hover {
    transform: scale(1.05);
  }
`;

const TopSection = styled.div`
  height: 150px;
  border-radius: 15px;
  display: flex;
  flex-direction: column;
  background: linear-gradient(
    45deg,
    rgb(4, 159, 187) 0%,
    rgb(80, 246, 255) 100%
  );
  position: relative;

  &::before {
    content: '';
    position: absolute;
    top: 30px;
    left: 0;
    background: rgba(255, 255, 255, 0);
    height: 15px;
    width: 15px;
    border-top-left-radius: 15px;
    box-shadow: -5px -5px 0 2px #1b233d;
  }
`;

const Border = styled.div`
  border-bottom-right-radius: 10px;
  height: 30px;
  width: 130px;
  background: #1b233d;
  position: relative;
  transform: skew(-40deg);
  box-shadow: -10px -10px 0 0 #1b233d;
  border-width: 0;
  color: #fff;

  &::before {
    content: '';
    position: absolute;
    width: 15px;
    height: 15px;
    top: 0;
    right: -15px;
    background: rgba(255, 255, 255, 0);
    border-top-left-radius: 10px;
    box-shadow: -5px -5px 0 2px #1b233d;
  }
`;

const Icons = styled.div`
  position: absolute;
  top: 0;
  width: 100%;
  height: 30px;
  display: flex;
  justify-content: space-between;
`;

const Logo = styled.div`
  height: 100%;
  aspect-ratio: 1;
  padding: 7px 0 7px 15px;
`;

const SocialMedia = styled.div`
  height: 100%;
  padding: 8px;
  display: flex;
  gap: 7px;
  cursor: pointer;
  font-size: 16px;

  .ant-menu-item-icon {
    height: 100%;
    color: #1b233d;
  }

  .ant-menu-item-icon:hover {
    color: white;
  }
`;

const Content = styled.div`
  border-top-left-radius: 15px;
  border-bottom-left-radius: 15px;
  border-bottom-right-radius: 15px;
  padding: 5px;
  flex: 1;
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
  overflow: auto;

  svg {
    height: 44px;
    width: 44px;
    background-color: rgba(128, 128, 128, 0.211);
    border-radius: 15px;
    cursor: pointer;
    transition:
      background 0.3s ease,
      transform 0.2s ease;
  }
`;

const BottomSection = styled.div`
  margin-top: 15px;
  padding: 10px 5px;
`;

const Title = styled.span`
  display: block;
  font-size: 17px;
  font-weight: bolder;
  color: white;
  text-align: center;
  letter-spacing: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
`;

const Row = styled.div`
  display: flex;
  justify-content: space-between;
  margin-top: 20px;
`;

const Item = styled.div`
  flex: 30%;
  text-align: center;
  padding: 5px;
  color: rgba(170, 222, 243, 0.721);

  &:nth-child(2) {
    border-left: 1px solid rgba(255, 255, 255, 0.126);
    border-right: 1px solid rgba(255, 255, 255, 0.126);
  }
`;

const BigText = styled.span`
  font-size: 12px;
  display: block;
`;

const RegularText = styled.span`
  font-size: 9px;
`;
