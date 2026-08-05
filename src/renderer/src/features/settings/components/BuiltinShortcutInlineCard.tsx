import React, { useCallback, useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { SettingsPagesCompProps } from '../pages';
import { Icon } from '../../../components/General';
import { IconPack } from '../../../components/Icon';
import { IIconProps } from '@icon-park/react/lib/runtime';
import { Power, Send, Up, Workbench } from '@icon-park/react';
import { BasicsCSSTransition } from '../../../components/basicsCSSTransition';
import { FontSize } from '../../../styles/FontSize';
import { Switch } from '../../../components/Form/Switch';
import { Button, Space, Tooltip } from 'antd';
import { ShortcutInput } from '../../../components/Form/ShortcutInput';
import {
  useSystemShortcutAppAdd,
  useSystemShortcutAppDetail,
  useSystemShortcutAppEdit,
} from '../../../apis/shortcut';
import { useMessage } from '../../../hooks/useMessage';
import { ShortcutSourceType } from '../../../../../main/utils/nodeServer/types/desktopLnk/ShortcutSql';
import { Color } from '../../../styles/Color';
import { InfoCircleOutlined } from '@ant-design/icons';

export type ShortcutCardParamsProps = {
  openLocalImg?: boolean;
  inside?: boolean;
  shortcutKey: string;
  onFresh?: () => void;
};

type ShortcutCardProps = SettingsPagesCompProps<ShortcutCardParamsProps>;

export const BuiltinShortcutInlineCard = ({ menu }: ShortcutCardProps) => {
  const params = menu.params;

  const { success, info: infoMessage } = useMessage();

  const [{ data: info }, freshInfo] = useSystemShortcutAppDetail();

  const [{ loading: editLoading }, editFetch] = useSystemShortcutAppEdit();

  const [, addShortcutFetch] = useSystemShortcutAppAdd();

  const [shortcutValue, setShortcutValue] = useState(info?.shortcut);

  const [switchOpen, setSwitchOpen] = useState<boolean>(!!info?.open);

  const [globalOpen, setGlobalOpen] = useState<boolean>(!!info?.global);

  const [showInfo, setShowInfo] = useState(false);

  const icon = useMemo(() => {
    if (menu.icon && typeof menu.icon === 'string') {
      if (typeof params !== 'string' && params?.openLocalImg) {
        return (
          <Icon
            className="settingsIcon"
            src={menu.icon}
            width={20}
            openLocalImg={params?.openLocalImg}
          />
        );
      }
      return <Icon className="settingsIcon" src={menu.icon} width={20} />;
    }
    if (menu.icon) {
      return (
        <span className="settingsIcon">
          <IconPack
            Comp={menu.icon as React.FunctionComponent<IIconProps>}
            size={20}
          />
        </span>
      );
    }
    return <Icon className="settingsIcon" src="home" width={20} />;
  }, [menu.icon, params]);

  const handleShowInfo = useCallback(async () => {
    const show = !showInfo;
    if (params?.shortcutKey && show) {
      await freshInfo({
        data: {
          name: params?.shortcutKey,
        },
      });
      setShowInfo(true);
      return;
    }
    setShowInfo(false);
  }, [freshInfo, params?.shortcutKey, showInfo]);

  const handleSubmit = useCallback(async () => {
    if (info?.shortcut === shortcutValue) {
      return;
    }
    if (info?.id) {
      if (!shortcutValue) {
        await editFetch({
          data: {
            id: info?.id,
            open: 0,
            shortcut: shortcutValue,
          },
        });
      } else {
        await editFetch({
          data: {
            id: info?.id,
            open: 1,
            shortcut: shortcutValue,
          },
        });
      }
    } else {
      if (shortcutValue) {
        // info 需要先进行创建
        await addShortcutFetch({
          data: {
            name: params?.shortcutKey as string,
            type: ShortcutSourceType.System,
            shortcut: shortcutValue,
            global: 1,
            open: 1,
            registerStatus: 2,
            autoStart: 0,
            autoStartCount: 1,
          },
        });
      }
    }
    await freshInfo({
      data: {
        name: params?.shortcutKey,
      },
    });
  }, [
    addShortcutFetch,
    editFetch,
    freshInfo,
    info?.id,
    info?.shortcut,
    params?.shortcutKey,
    shortcutValue,
  ]);

  const handleShortcutValueChange = useCallback(async (newValue: string) => {
    setShortcutValue(newValue);
  }, []);

  const handleSwitchChange = useCallback(
    async (checked: boolean) => {
      if (!info?.id || !info.shortcut) {
        infoMessage('请先配置快捷键~');
        return;
      }
      setSwitchOpen(checked);

      if (info?.id) {
        await editFetch({
          data: {
            id: info?.id,
            open: +checked,
          },
        });
      }

      if (info.global === 0) {
        success('修改成功, 非全局快捷键需软件重启后生效!');
      }
    },
    [editFetch, info, infoMessage, success],
  );

  const handleGlobalChange = useCallback(
    async (checked: boolean) => {
      if (!info?.id) {
        infoMessage('请先配置快捷键~');
        return;
      }
      setGlobalOpen(checked);

      if (info?.id) {
        await editFetch({
          data: {
            id: info?.id,
            global: +checked,
          },
        });
      }

      if (+checked === 0) {
        success('修改成功, 非全局快捷键需软件重启后生效!');
      }
    },
    [editFetch, info?.id, infoMessage, success],
  );

  useEffect(() => {
    if (menu.params?.shortcutKey && info) {
      if (info) {
        if (info.open !== undefined && +switchOpen !== info.open) {
          setSwitchOpen(!!info.open);
        }

        if (info.shortcut !== undefined && shortcutValue !== info.shortcut) {
          setShortcutValue(info.shortcut);
        }

        if (info.global !== undefined && +globalOpen !== info.global) {
          setGlobalOpen(!!info.global);
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info]);

  return (
    <>
      <ShortcutTile key={menu.name} className="tile">
        <div
          className="flex flex-1"
          style={{
            height: '100%',
            alignItems: 'center',
          }}
          onClick={handleShowInfo}
        >
          {icon}
          <div
            style={{
              flex: 1,
            }}
          >
            <p>{menu.name}</p>
            <p className="tile_desc">{menu.desc}</p>
          </div>
          <TopIconWrapper className={showInfo ? 'showInfo' : undefined}>
            <IconPack Comp={Up} size={20} />
          </TopIconWrapper>
        </div>
      </ShortcutTile>
      <BasicsCSSTransition model="bottom" appear show={showInfo}>
        <InfoWrapper className={showInfo ? 'show' : undefined}>
          <div style={{ paddingRight: 16, marginBottom: 7 }} className="tile">
            <span className="settingsIcon">
              <IconPack Comp={Power} size={20} />
            </span>
            <div
              style={{
                flex: 1,
              }}
            >
              <p>功能启用</p>
              <p className="tile_desc">功能开启情况下,软件启动时会自动注册</p>
            </div>
            <ShortInputWrapper>
              <Switch
                style={{
                  paddingInlineStart: '24px',
                  paddingInlineEnd: '9px',
                }}
                loading={editLoading}
                checked={switchOpen}
                onChange={handleSwitchChange}
              />
            </ShortInputWrapper>
          </div>
          <div style={{ paddingRight: 16, marginBottom: 7 }} className="tile">
            <span className="settingsIcon">
              <IconPack Comp={Workbench} size={20} />
            </span>
            <div
              style={{
                flex: 1,
              }}
            >
              <p>全局快捷键</p>
              <p className="tile_desc">
                功能开启情况下,软件最小化时也可以进行快捷键呼出
              </p>
            </div>
            <ShortInputWrapper>
              <Switch
                className="no-reset"
                style={{
                  paddingInlineStart: '24px',
                  paddingInlineEnd: '9px',
                }}
                loading={editLoading}
                checked={globalOpen}
                onChange={handleGlobalChange}
              />
            </ShortInputWrapper>
          </div>
          <div style={{ paddingRight: 16, marginBottom: 7 }} className="tile">
            <span className="settingsIcon">
              <IconPack Comp={Workbench} size={20} />
            </span>
            <div
              style={{
                flex: 1,
              }}
            >
              <p>快捷键配置</p>
              <p className="tile_desc">
                需配置快捷键才会起效,配置好后请点击右侧按钮保存(如未生效,请重启软件)
              </p>
            </div>
            <Space.Compact>
              <ShortcutInput
                value={shortcutValue}
                onChange={handleShortcutValueChange}
                className="desktop_search_custom"
                style={
                  info?.id && info?.registerStatus === 0
                    ? {
                        color: Color.Error,
                      }
                    : undefined
                }
              />
              <Tooltip title="设置快捷键(为空时移除)">
                <Button
                  loading={editLoading}
                  style={{
                    padding: '0 10px',
                    background: 'rgba(0,0,0,0)',
                  }}
                  onClick={handleSubmit}
                >
                  <IconPack
                    Comp={Send}
                    style={{
                      fontSize: 16,
                      color: '#2c68ff',
                    }}
                  />
                </Button>
              </Tooltip>
              {info?.id && info?.registerStatus === 0 && (
                <ErrorWrapper>
                  <Tooltip title="快捷键注册失败(快捷键冲突或已被注册)">
                    <InfoCircleOutlined
                      style={{
                        color: Color.Error,
                      }}
                    />
                  </Tooltip>
                </ErrorWrapper>
              )}
            </Space.Compact>
          </div>
        </InfoWrapper>
      </BasicsCSSTransition>
    </>
  );
};

const ShortInputWrapper = styled.div`
  display: flex;
  flex-direction: column;
  align-content: center;
  font-size: ${FontSize.Small};
  input {
    font-size: ${FontSize.Small};
  }
`;

const ShortcutTile = styled.div`
  position: relative;
  z-index: 5;

  &.settingsIcon {
    display: flex;
    align-items: center;
  }
  &::after {
    content: ' ' !important;
    transform: rotateZ(-90deg);
  }
`;

const TopIconWrapper = styled.div`
  transition: all 0.5s;
  align-items: center;
  display: flex;
  position: absolute;
  right: 16px;
  top: 0;
  bottom: 0;

  &.showInfo {
    transform: rotateZ(180deg);
  }
`;

const InfoWrapper = styled.div`
  width: min(96%, 1000px);
  margin: 0 7px !important;
  &.show {
    .tile::after {
      content: ' ' !important;
    }
  }
`;

const ErrorWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  margin-left: 6px !important;
  font-size: ${FontSize.XLarge};
`;