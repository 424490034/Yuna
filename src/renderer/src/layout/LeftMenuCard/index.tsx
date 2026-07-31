import React, { useCallback } from 'react';
import LogoImg from '../../assets/basics/icon.png';
import { IpcMainKey } from '../../consts/ipcRenderer';
import styled from 'styled-components';
import { FontSize } from '../../styles/FontSize';
import { Color } from '../../styles/Color';
import { FontWeight } from '../../styles/FontWeight';

export const LeftMenuCard = () => {
  const handleClickMinWindow = useCallback(() => {
    window.electron?.ipcRenderer.sendMessage(IpcMainKey.MinMainWindow);
  }, []);

  const handleClickCloseWindow = useCallback(() => {
    window.electron?.ipcRenderer.sendMessage(IpcMainKey.ExitMainWindow);
  }, []);

  return (
    <HeaderWrapper>
      <TitleWrapper>
        <Logo src={LogoImg} />
      </TitleWrapper>
      <ActionsWrapper>
        <MinIcon title="最小化" onClick={handleClickMinWindow} />
        <CloseIcon title="关闭窗口" onClick={handleClickCloseWindow} />
      </ActionsWrapper>
    </HeaderWrapper>
  );
};

export const HeaderWrapper = styled.div`
  height: 30px;
  display: flex;
  align-items: center;
  padding: 0 10px;
`;

export const TitleWrapper = styled.div`
  flex: 1;
  color: var(--text-primary);
  font-size: ${FontSize.XLarge};
  font-weight: ${FontWeight.Bold};
  display: flex;
  align-items: center;
  user-select: none;
`;

export const Logo = styled.img`
  border-radius: 50%;

  width: 30px;
  height: 30px;
  margin-top: 6px;
`;

export const ActionsWrapper = styled.div`
  flex: 1;
  text-align: right;
`;

export const CloseIcon = styled.span`
  display: inline-block;
  width: 15px;
  height: 15px;

  border-radius: 50%;
  background-color: ${Color.CloseIcon};
  cursor: pointer;
`;

export const MinIcon = styled.span`
  display: inline-block;
  width: 15px;
  height: 15px;

  border-radius: 50%;
  background-color: ${Color.MinIcon};
  cursor: pointer;

  margin-right: 12px;
`;
