import React, { useCallback } from 'react';
import { Left } from '@icon-park/react';
import styled from 'styled-components';
import { Color } from '../../styles/Color';
import { IpcMainKey } from '../../consts/ipcRenderer';
import LogoImg from '../../assets/basics/icon.png';
import { FontSize } from '../../styles/FontSize';
import { FontWeight } from '../../styles/FontWeight';
import { DynamicFitHOC } from '../../components/Layout/DynamicFitHOC';
import { IconPack } from '../../components/Icon';
import { useUserLayoutConfigContext } from '../../providers/Layout/userLayoutConfig';

export const BasicsInfoCard = () => {
  const { handleFoldCheck } = useUserLayoutConfigContext();

  const handleClickMinWindow = useCallback(() => {
    window.electron?.ipcRenderer.sendMessage(IpcMainKey.MinMainWindow);
  }, []);

  const handleClickCloseWindow = useCallback(() => {
    window.electron?.ipcRenderer.sendMessage(IpcMainKey.ExitMainWindow);
  }, []);

  return (
    <Wrapper>
      <ActionsWrapper>
        <CloseIcon title="关闭窗口" onClick={handleClickCloseWindow} />
        <MaxIcon title="最大化(暂不支持)" />
        <MinIcon title="最小化" onClick={handleClickMinWindow} />
        <DropWrapper />
      </ActionsWrapper>
      <BasicsWrapper unFoldClass="basics-unfold" foldClass="basics-fold">
        <Logo src={LogoImg} />
        <DynamicFitHOC>
          <Title>前端项目管理终端</Title>
        </DynamicFitHOC>
        <FoldIconWrapper
          onClick={handleFoldCheck}
          unFoldClass="unfold-icon"
          foldClass="fold-icon"
        >
          <IconPack Comp={Left} size={FontSize.XLarge} />
        </FoldIconWrapper>
      </BasicsWrapper>
    </Wrapper>
  );
};

const Wrapper = styled.div``;

const BasicsWrapper = styled(DynamicFitHOC)`
  display: flex;
  align-items: center;
  position: relative;
  width: 100%;
  padding-bottom: 24px;
  border-bottom: 1px solid ${Color.LayoutBorder};

  &.basics-fold {
    justify-content: center;
  }

  &.basics-unfold {
  }
`;

const FoldIconWrapper = styled(DynamicFitHOC)`
  line-height: 12px;
  display: inline-block;
  transition: all 0.5s;
  cursor: pointer;
  background: ${Color.LayoutContentBackground};
  color: ${Color.IconBackground};

  border-top-left-radius: 10px;
  border-bottom-left-radius: 10px;

  width: 20px;
  height: 50px;

  text-align: center;
  line-height: 55px;

  &.unfold-icon {
    position: absolute;
    right: -15px;
    transform: rotateZ(0deg);
  }

  &.fold-icon {
    position: absolute;
    right: -25px;
    transform: rotateZ(180deg);
  }
`;

const Title = styled.div`
  font-size: ${FontSize.XLarge};
  color: ${Color.TextPrimary};
  font-weight: ${FontWeight.Bold};
  margin-left: 12px;
`;

export const Logo = styled.img`
  border-radius: 50%;

  width: 50px;
  height: 50px;
  margin-top: 6px;
  -webkit-app-region: drag;
`;

const ActionsWrapper = styled.div`
  margin-bottom: 12px;
  display: flex;
  -webkit-user-select: none;
  -moz-user-select: none;
  -ms-user-select: none;
  user-select: none;
`;

const CloseIcon = styled.span`
  display: inline-block;
  width: 15px;
  height: 15px;

  border-radius: 50%;
  background-color: ${Color.CloseIcon};
  cursor: pointer;
`;

const MaxIcon = styled.span`
  display: inline-block;
  width: 15px;
  height: 15px;

  border-radius: 50%;
  background-color: ${Color.MaxIcon};
  cursor: pointer;

  margin-left: 12px;
`;

const MinIcon = styled.span`
  display: inline-block;
  width: 15px;
  height: 15px;

  border-radius: 50%;
  background-color: ${Color.MinIcon};
  cursor: pointer;

  margin-left: 12px;
`;

const DropWrapper = styled.div`
  flex: 1;
  height: 15px;
  cursor: move;
  -webkit-app-region: drag;
`;
