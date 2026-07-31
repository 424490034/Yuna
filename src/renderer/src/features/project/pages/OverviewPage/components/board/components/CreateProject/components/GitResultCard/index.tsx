import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../../../../../../styles/Color';
import { Button } from 'antd';
import { Form } from '../../../../../../../../../../components/Form';
import { NewProjectFormName } from '../NewProject/consts/form';
import { OrderRunStatusKeys } from '../../../../../../../../../../consts/order';
import { OutPutOrder } from '../../../../../../../../../../utils/orderOutPut';
import { IpcMainKey } from '../../../../../../../../../../consts/ipcRenderer';

type GitResultCardProps = {
  value?: OrderRunStatusKeys;
  onChange?: (status: OrderRunStatusKeys) => void;
};

export const GitResultCard = ({ value, onChange }: GitResultCardProps) => {
  const removeFunc = useRef<(() => void) | null>(undefined);

  const orderCallback = useCallback(
    (status: OrderRunStatusKeys) => {
      onChange?.(status);
    },
    [onChange],
  );

  const orderOutPut = useRef(
    new OutPutOrder({
      select: '#new-project-git-result',
      callback: orderCallback,
    }),
  );

  useEffect(() => {
    handleMessage();
    return () => {
      if (removeFunc.current) removeFunc.current();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleMessage = useCallback(() => {
    // 注册后台监听 - 单向通道 同时只能有一个
    removeFunc.current = window.electron?.ipcRenderer.on(
      IpcMainKey.CodeListen,
      (data, child, isClose) => {
        orderOutPut.current.outputStr(
          data as string,
          child as string,
          isClose as boolean,
        );
      },
    );
  }, []);

  const remoteGitUrl = Form.useWatch(NewProjectFormName.RemoteRepoAddress);

  const remoteLocalUrl = Form.useWatch(NewProjectFormName.LocalRemoteAddress);

  const isPullOk = remoteGitUrl && remoteLocalUrl;

  const handleStartPull = useCallback(() => {
    onChange?.(OrderRunStatusKeys.Running);
    window.electron?.ipcRenderer.sendMessage(IpcMainKey.CodeRunStart, [
      {
        name: '仓库拉取',
        order: `git clone ${remoteGitUrl}`,
        projectPath: remoteLocalUrl,
      },
    ]);
  }, [onChange, remoteGitUrl, remoteLocalUrl]);

  const textBtn = useMemo(() => {
    const text = {
      [OrderRunStatusKeys.Success]: '拉取成功',
      [OrderRunStatusKeys.Error]: '拉取失败',
      [OrderRunStatusKeys.Running]: '拉取中',
      [OrderRunStatusKeys.Init]: undefined,
    }[value as OrderRunStatusKeys];

    return text ?? '代码拉取';
  }, [value]);
  return (
    <Wrapper>
      <TitleWrapper>
        <Title>仓库拉取详情</Title>
        <div>
          <StyledButton
            disabled={!isPullOk || value === OrderRunStatusKeys.Success}
            type="primary"
            onClick={() => onChange?.(OrderRunStatusKeys.Success)}
            style={{
              marginRight: 8,
            }}
          >
            已手动拉取
          </StyledButton>
          <StyledButton
            onClick={handleStartPull}
            disabled={!isPullOk || value === OrderRunStatusKeys.Success}
            type="primary"
            loading={OrderRunStatusKeys.Running === value}
          >
            {isPullOk ? textBtn : '请填写地址'}
          </StyledButton>
        </div>
      </TitleWrapper>
      <Body id="new-project-git-result"></Body>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  color: ${Color.White};
  background: url('img/project/dynamic_bgc.png') repeat;
  width: 100%;
  transition: all 0.5s;
  height: 260px;
  opacity: 1;
  border-radius: 15px;
  -webkit-border-radius: 15px;
  -moz-border-radius: 15px;
  -ms-border-radius: 15px;
  -o-border-radius: 15px;
  padding: 12px;
  position: relative;
`;

const TitleWrapper = styled.div`
  color: #fff;
  font-size: 18px;
  height: 28px;
  display: flex;
  justify-content: space-between;
  position: relative;
  z-index: 10;
`;

const Title = styled.div`
  &::after {
    content: ':';
    position: relative;
    top: -0.5px;
    margin: 0 8px 0 2px;
  }
`;

const Body = styled.div`
  overflow-x: hidden;
  overflow-y: auto;
  position: absolute;
  left: 12px;
  right: 12px;
  top: 40px;
  bottom: 12px;
`;

const StyledButton = styled(Button)`
  background: ${Color.Primary};
  &[disabled] {
    background-color: ${Color.DisableBackground};
    color: ${Color.DisableColor};
  }
`;
