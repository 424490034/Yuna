import React, { useMemo, useState } from 'react';
import styled from 'styled-components';
import { LocalImage } from '../../../../../../../../components/localImage';
import { CreateTypeSwitch } from './components/CreateTypeSwitch';
import { CreateProjectTabKeys, CreateProjectTabOptions } from './consts';
import { NewProject } from './components/NewProject';
import { ProjectFolder } from './components/ProjectFolder';
import { SwitchTransition, CSSTransition } from 'react-transition-group';
import { CSSTransitionTopClassNames } from '../../../../../../../../consts/globalCssNames';

export const CreateProjectCard = () => {
  const [projectTabKey, setProjectTabKey] = useState<CreateProjectTabKeys>(
    CreateProjectTabKeys.NewProject
  );

  const Comp = useMemo(() => {
    return {
      [CreateProjectTabKeys.NewProject]: NewProject,
      [CreateProjectTabKeys.ProjectFolder]: ProjectFolder,
    }[projectTabKey];
  }, [projectTabKey]);
  return (
    <Wrapper>
      <Content>
        <TitleWrapper>
          <Title>
            <LocalImage
              className="desc-image"
              name="desc_title"
              width={17}
              height={20}
            />
            项目添加
          </Title>
          <CreateTypeSwitch
            tabs={CreateProjectTabOptions}
            value={projectTabKey}
            handleChange={setProjectTabKey}
          />
        </TitleWrapper>
        <BasicsWrapper>
          <BasicsBodyWrapper className="basics-body-create">
            <SwitchTransition>
              <CSSTransition
                key={projectTabKey}
                timeout={200}
                classNames={CSSTransitionTopClassNames}
                unmountOnExit
                appear={false}
              >
                <Comp />
              </CSSTransition>
            </SwitchTransition>
            <Image name="bg" fileType="svg" />
          </BasicsBodyWrapper>
        </BasicsWrapper>
      </Content>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  flex: 1;

  position: relative;
  display: flex;
`;

const Content = styled.div`
  background: url('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACMAAAAjCAYAAAAe2bNZAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAABOSURBVFhH7c6xCQAgDAVRR9A6E4hLu4uLiWJ7tSnuQcIvr2TRYsw3/zOGGEOMIcYQY4gxxBhiDDGGGEOMIcYQY4gxxBhiDLkx52W4Gn1tuslCtHJvL54AAAAASUVORK5CYII=')
    rgb(40, 40, 45);
  flex: 1;
  position: relative;
  z-index: 2;
  padding: 24px;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
`;

const Image = styled(LocalImage)`
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 1;
  height: 100%;
  width: 100%;
`;

const TitleWrapper = styled.div`
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
`;

const Title = styled.div`
  color: #fff;
  font-size: 16px;
  font-weight: 600;
  display: flex;
  align-items: center;
  > .desc-image {
    margin-right: 8px;
  }
`;

const BasicsWrapper = styled.div`
  flex: 1;
  display: flex;
  border-radius: 22px;

  background-image: linear-gradient(163deg, #00ff75 0%, #3700ff 100%);
  transition: all 0.3s;

  &:hover {
    box-shadow: 0px 0px 30px 1px rgba(0, 255, 117, 0.3);
    .basics-body-create {
      transform: scale(0.99);
      border-radius: 20px;
    }
  }
`;

const BasicsBodyWrapper = styled.div`
  border-radius: 22px;
  position: relative;

  color: #fff;
  padding: 24px;
  background-color: #171717;
  transition: all 0.2s;

  flex: 1;
`;
