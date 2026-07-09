import React, { useCallback } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../../../../../../styles/Color';
import BgcImage from '../../../../../../../../../../assets/project/detail_bgc.png';
import { FontWeight } from '../../../../../../../../../../styles/FontWeight';
import { FontSize } from '../../../../../../../../../../styles/FontSize';
import { ProjectDetail } from '../../../../../../../../../../../../main/utils/nodeServer/server/project/newBasicsInfo/detail';
import { Tooltip } from 'antd';
import { SyncOutlined } from '@ant-design/icons';
import { IconPack } from '../../../../../../../../../../components/Icon';
import {
  Back,
  CodeComputer,
  DeleteFour,
  Editor,
  FolderCode,
  FolderOpen,
} from '@icon-park/react';
import { useContextMenuOpenExplorer } from '../../../../../../../../../../apis/contextMenu/basicsOrder';
import { ProjectEditCard } from '../../../../../../../../components/ProjectEditCard';
import { QuickStartConfig } from '../../../../../../../../components/QuickStartConfig';
import { OpenOrderComp } from '../../../projectListCard/components/BasicsCard/components/OpenOrders';
import { ProjectOrderSvgDict } from '../../../../../../../../consts/svg';
import { ProjectControl } from '../../../../../../../../../../../../main/utils/nodeServer/types/project/controlType';
import { useProjectTabConfigContext } from '../../../../../../../../providers/useTabConfig';
import { OperateFloorTabKeys } from '../../../../consts/tab';

type BasicsInfoProps = {
  projectModel: ProjectDetail;
  loading: boolean;
  onRefresh: () => void;
  onRemove: (id: number) => void;
  controlData: ProjectControl;
};

export const BasicsInfo = ({
  projectModel,
  loading,
  onRefresh,
  onRemove,
  controlData,
}: BasicsInfoProps) => {
  const [, openExplorer] = useContextMenuOpenExplorer();

  const { updateOperateFloorTabKey } = useProjectTabConfigContext();

  const handleOpenExplorer = useCallback(async () => {
    openExplorer({
      data: {
        projectId: projectModel.id,
      },
    });
  }, [openExplorer, projectModel.id]);

  const handleBack = useCallback(() => {
    updateOperateFloorTabKey(OperateFloorTabKeys.ProjectList);
  }, [updateOperateFloorTabKey]);
  return (
    <Wrapper>
      <TopWrapper>
        <ProjectNameCard>{projectModel.projectType}</ProjectNameCard>
        <TopAction>
          <Tooltip title="刷新">
            <SyncOutlined
              className="cursor-pointer"
              spin={loading}
              onClick={() => onRefresh()}
            />
          </Tooltip>
          {/* 快捷启动配置 */}
          <QuickStartConfig
            projectModel={projectModel}
            onRefreshPage={onRefresh}
          />
          {/* 编辑 */}
          <ProjectEditCard
            projectModel={projectModel}
            onRefreshPage={onRefresh}
          />
          <Tooltip title="删除">
            <span
              className="cursor-pointer"
              onClick={() => onRemove(projectModel.id)}
            >
              <IconPack
                Comp={DeleteFour}
                theme="filled"
                size="16"
                color={Color.Error}
              />
            </span>
          </Tooltip>
          <Tooltip title="返回">
            <span className="cursor-pointer" onClick={handleBack}>
              <IconPack Comp={Back} theme="filled" size="16" />
            </span>
          </Tooltip>
        </TopAction>
      </TopWrapper>
      <BackgroundImage src={BgcImage} />
      <Body>
        <InfoWrapper>
          <Avatar>
            <span>{projectModel.projectName[0]?.toUpperCase()}</span>
          </Avatar>
          <TitleWrapper>
            <Title>{projectModel.projectName}</Title>
            <Desc onClick={handleOpenExplorer}>
              {projectModel.projectLocalPath}
              <IconPack
                Comp={FolderOpen}
                theme="filled"
                size="12"
                color={Color.Folder}
                style={{
                  marginLeft: 8,
                }}
              />
            </Desc>
          </TitleWrapper>
          <QuickWrapper>
            {projectModel.quickStartList &&
              projectModel.quickStartList?.map((item) => {
                const Comp = OpenOrderComp[item.type];

                const svg = item.svg && ProjectOrderSvgDict[item.svg];

                return (
                  <Comp
                    key={item.id}
                    svg={svg}
                    order={item.order}
                    title={item.title}
                    controlData={controlData}
                    projectModel={projectModel}
                    isShowTooltip={false}
                  />
                );
              })}
          </QuickWrapper>
        </InfoWrapper>
        <StatWrapper>
          <StatCard>
            <StatTitle>
              <IconPack
                Comp={Editor}
                theme="outline"
                size="12"
                color={Color.TextColor}
                style={{
                  marginLeft: 8,
                  marginRight: 8,
                }}
              />
              今日项目修改
            </StatTitle>
            <StatValue>{projectModel.stat.editNum}</StatValue>
          </StatCard>
          <StatCard>
            <StatTitle>
              <IconPack
                Comp={CodeComputer}
                theme="outline"
                size="12"
                color={Color.TextColor}
                style={{
                  marginLeft: 8,
                  marginRight: 8,
                }}
              />
              今日快捷启动
            </StatTitle>
            <StatValue>{projectModel.stat.startNum}</StatValue>
          </StatCard>
          <StatCard>
            <StatTitle>
              <IconPack
                Comp={FolderCode}
                theme="outline"
                size="12"
                color={Color.TextColor}
                style={{
                  marginLeft: 8,
                  marginRight: 8,
                }}
              />
              今日指令运行
            </StatTitle>
            <StatValue>{projectModel.stat.orderRunNum}</StatValue>
          </StatCard>
        </StatWrapper>
      </Body>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 100%;
  height: 194px;

  z-index: 5;
  position: sticky;
  top: 0;
  left: 0;
  right: 0;
  background: ${Color.White};
`;

const TopWrapper = styled.div`
  height: 50px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 12px;
  position: relative;
  z-index: 3;
`;

const TopAction = styled.div`
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 8px;
`;

const ProjectNameCard = styled.div`
  min-width: 68px;
  height: 30px;
  background-color: ${Color.Black};
  color: ${Color.White};
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Bold};
  position: relative;
  border-top-left-radius: 8px;
  border-bottom-left-radius: 8px;
  text-align: center;
  line-height: 30px;
  padding: 0 8px;
  margin-right: 12px;

  &::before {
    content: ' ';
    width: 30px;
    height: 30px;
    border-top: 15px solid transparent;
    border-bottom: 15px solid transparent;
    border-left: 15px solid ${Color.Black};
    border-right: 15px solid transparent;
    position: absolute;
    right: -30px;
    top: 0px;
  }
`;

const BackgroundImage = styled.img`
  position: absolute;
  top: 0px;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 1;
  width: 100%;
  height: 192px;
  border-top: 2px solid ${Color.BorderColor};
  border-bottom: 2px solid ${Color.BorderColor};
`;

const Body = styled.div`
  width: 100%;
  position: relative;
  z-index: 3;
  padding: 0 12px;
`;

const InfoWrapper = styled.div`
  margin-top: 12px;
  height: 64px;
  display: flex;
`;

const Avatar = styled.div`
  width: 64px;
  height: 64px;
  border-radius: 8px;
  background-color: #f4f0ff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: ${FontSize.XXXXXLarge};
  font-weight: ${FontWeight.Bold};
`;

const TitleWrapper = styled.div`
  padding: 0 12px;
`;

const Title = styled.div`
  margin-top: 8px;
  font-size: ${FontSize.Large};
  color: ${Color.TextColor};
  font-weight: ${FontWeight.Bold};
`;

const Desc = styled.div`
  margin-top: 3px;
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
  font-weight: ${FontWeight.Bold};
  display: flex;
  align-items: center;
  cursor: pointer;
`;

const StatWrapper = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
`;

const StatCard = styled.div`
  min-width: 60px;
  vertical-align: middle;
  font-size: ${FontSize.Small};
  border: 1px solid #bfbfbf;
  border-radius: 8px;
  box-shadow: inset 0 0 0 1px #bfbfbf;
  display: flex;
  padding: 0 4px;
  align-items: center;
  background-color: ${Color.White};
`;

const StatTitle = styled.div`
  border-right: 2px solid #bfbfbf;
  padding: 4px 0;
  padding-right: 8px;
  display: flex;
  align-items: center;
`;

const StatValue = styled.div`
  min-width: 30px;
  text-align: center;
  font-weight: ${FontWeight.Bold};
  font-size: ${FontSize.Large};
`;

const QuickWrapper = styled.div`
  flex: 1;
  text-align: right;
  border-radius: 15px;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  & > div {
    width: 50px;
    height: 50px;
  }
  svg {
    border-radius: 15px;
    width: 100%;
    height: 100%;
    padding: 10px;
    cursor: pointer;
    transition: background 0.3s ease, transform 0.2s ease;
    background-color: rgba(128, 128, 128, 0.211);
  }
`;
