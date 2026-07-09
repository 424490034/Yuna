import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { SettingsPagesCompProps } from '../pages';
import { Icon } from '../../../components/General';
import { IconPack } from '../../../components/Icon';
import { IIconProps } from '@icon-park/react/lib/runtime';
import styled from 'styled-components';
import { ShortcutInput } from '../../../components/Form/ShortcutInput';
import { FontSize } from '../../../styles/FontSize';
import { Button, Checkbox, InputNumber, Space, Tooltip } from 'antd';
import { Send } from '@icon-park/react';
import { Switch } from '../../../components/Form/Switch';
import {
  useSystemShortcutAppAdd,
  useSystemShortcutAppDetail,
  useSystemShortcutAppEdit,
} from '../../../apis/shortcut';
import { CheckboxChangeEvent } from 'antd/lib/checkbox';
import { ShortcutSourceType } from '../../../../../main/utils/nodeServer/types/desktopLnk/ShortcutSql';
import { useMessage } from '../../../hooks/useMessage';
import { InfoCircleOutlined } from '@ant-design/icons';
import { Color } from '../../../styles/Color';

export type ShortcutCardParamsProps = {
  openLocalImg?: boolean;
  inside?: boolean;
  shortcutKey: string;
  onFresh: () => void;
};

type ShortcutCardProps = SettingsPagesCompProps<ShortcutCardParamsProps>;

export const ShortcutCard = ({ menu }: ShortcutCardProps) => {
  const [, addShortcutFetch] = useSystemShortcutAppAdd();

  const params = menu.params;

  const [{ data: info }, freshInfo] = useSystemShortcutAppDetail(
    params?.shortcutKey
  );

  const { success } = useMessage();

  const [shortcutValue, setShortcutValue] = useState(info?.shortcut);

  const [switchOpen, setSwitchOpen] = useState<boolean>(!!info?.open);

  const [globalOpen, setGlobalOpen] = useState<boolean>(!!info?.global);

  // info 联动自启动开关状态
  const [autoStartOpen, setAutoStartOpen] = useState<boolean>(
    !!info?.autoStart
  );

  // info 联动启动次数
  const [autoStartCount, setAutoStartCount] = useState<number>(
    info?.autoStartCount ?? 1
  );

  const [{ loading: editLoading }, editFetch] = useSystemShortcutAppEdit();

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
    success('修改成功,软件重启后生效!');
  }, [
    addShortcutFetch,
    editFetch,
    freshInfo,
    info?.id,
    info?.shortcut,
    params?.shortcutKey,
    shortcutValue,
    success,
  ]);

  const handleShortcutValueChange = useCallback(async (newValue: string) => {
    setShortcutValue(newValue);
  }, []);

  const handleSwitchChange = useCallback(
    async (checked: boolean) => {
      setSwitchOpen(checked);

      if (info?.id) {
        await editFetch({
          data: {
            id: info?.id,
            open: +checked,
          },
        });
      }

      // info 功能启用关闭时,联动自启动也关闭
      if (!checked && autoStartOpen) {
        setAutoStartOpen(false);
        if (info?.id) {
          await editFetch({
            data: {
              id: info?.id,
              autoStart: 0,
            },
          });
        }
      }

      success('修改成功,软件重启后生效!');
    },
    [autoStartOpen, editFetch, info?.id, success]
  );

  const handleGlobalChange = useCallback(
    async (e: CheckboxChangeEvent) => {
      const { checked } = e.target;

      setGlobalOpen(checked);

      if (info?.id) {
        await editFetch({
          data: {
            id: info?.id,
            global: +checked,
          },
        });
      }
      success('修改成功,软件重启后生效!');
    },
    [editFetch, info?.id, success]
  );

  // info 联动自启动开关变更
  const handleAutoStartChange = useCallback(
    async (e: CheckboxChangeEvent) => {
      const { checked } = e.target;

      // info 功能启用未开启时,不允许开启联动自启动
      if (checked && !switchOpen) {
        return;
      }

      setAutoStartOpen(checked);

      if (info?.id) {
        await editFetch({
          data: {
            id: info?.id,
            autoStart: +checked,
          },
        });
      }
      success('修改成功,软件重启后生效!');
    },
    [editFetch, info?.id, success, switchOpen]
  );

  // info 联动启动次数变更
  const handleAutoStartCountChange = useCallback(
    async (value: number | null) => {
      const count = value ?? 1;
      setAutoStartCount(count);

      if (info?.id) {
        await editFetch({
          data: {
            id: info?.id,
            autoStartCount: count,
          },
        });
      }
    },
    [editFetch, info?.id]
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

        if (info.autoStart !== undefined && +autoStartOpen !== info.autoStart) {
          setAutoStartOpen(!!info.autoStart);
        }

        if (
          info.autoStartCount !== undefined &&
          autoStartCount !== info.autoStartCount
        ) {
          setAutoStartCount(info.autoStartCount ?? 1);
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info]);

  return (
    <ShortcutTile style={{ paddingRight: 7 }} key={menu.name} className="tile">
      {icon}
      <div
        style={{
          flex: 1,
        }}
      >
        <p>
          {menu.name}
          <span
            style={{
              marginLeft: 6,
            }}
          >
            {info?.id && (
              <Switch
                style={{
                  position: 'relative',
                  top: '-1px',
                }}
                loading={editLoading}
                size="small"
                checked={switchOpen}
                onChange={handleSwitchChange}
              />
            )}
          </span>
        </p>
        <p className="tile_desc">{menu.desc}</p>
      </div>
      <ShortInputWrapper>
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
        {switchOpen && info?.id && !params?.inside && (
          <span
            style={{
              marginLeft: 6,
            }}
          >
            <Checkbox
              style={{
                fontSize: 10,
              }}
              checked={globalOpen}
              onChange={handleGlobalChange}
            >
              <span
                style={{
                  marginLeft: 6,
                }}
              >
                全局注册
              </span>
            </Checkbox>
            <Checkbox
              style={{
                fontSize: 10,
                marginLeft: 6,
              }}
              checked={autoStartOpen}
              onChange={handleAutoStartChange}
            >
              <span
                style={{
                  marginLeft: 6,
                }}
              >
                联动自启动
              </span>
            </Checkbox>
            {autoStartOpen && (
              <InputNumber
                min={1}
                max={10}
                value={autoStartCount}
                onChange={handleAutoStartCountChange}
                size="small"
                style={{ width: 50, marginLeft: 4 }}
                addonAfter="次"
              />
            )}
          </span>
        )}
      </ShortInputWrapper>
    </ShortcutTile>
  );
};

const ShortcutTile = styled.div`
  &::after {
    content: ' ' !important;
    transform: scaleY(2);
  }
`;

const ShortInputWrapper = styled.div`
  display: flex;
  flex-direction: column;
  align-content: center;
  font-size: ${FontSize.Small};
  input {
    font-size: ${FontSize.Small};
  }
`;

const ErrorWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  margin-left: 6px !important;
  font-size: ${FontSize.XLarge};
`;
