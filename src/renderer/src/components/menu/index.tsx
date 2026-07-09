/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { ReactNode } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { Icon } from '../General';
import './menu.scss';

import * as Actions from '../../utils';
import { AllReducers } from '../../reducers';
import { ContextMenuKeys } from '../../consts/contextMenu';
import styled, { CSSProperties } from 'styled-components';
import {
  ContextMenuPayloadType,
  useContextmenuHook,
} from '../../hooks/useContextmenuHook';
import { Spinner } from '../Spinner';

type Tmpos = {
  top?: number | null;
  left?: number | null;
  right?: number | null;
  bottom?: number | null;
};

export const ActMenu = () => {
  const [{ menu, menuData, menus = [], loading }, { onContextMenuChange }] =
    useContextmenuHook();

  const { abpos, isLeft } = useSelector((state: AllReducers) => {
    const acount =
      state.menus.menus[state.menus.opts as keyof typeof state.menus.menus]
        .length || 0;
    const tmpos: Tmpos = {
      top: state.menus.top,
      left: state.menus.left,
    };
    let tmpLeft = false;

    const wnwidth = window.innerWidth,
      wnHeight = window.innerHeight;

    const eWidth = 312,
      eHeight = acount * 28;

    tmpLeft = wnwidth - (tmpos.left as number) > 504;
    if (wnwidth - (tmpos.left as number) < eWidth) {
      tmpos.left = wnwidth - eWidth;
    }

    if (wnHeight - (tmpos.top as number) < eHeight) {
      tmpos.bottom = wnHeight - (tmpos.top as number);
      tmpos.top = null;
    }

    return {
      abpos: tmpos,
      isLeft: tmpLeft,
    };
  });

  const dispatch = useDispatch();

  const clickDispatch = async (
    event: React.MouseEvent<HTMLDivElement, MouseEvent>,
    params?: ContextMenuPayloadType
  ) => {
    event.stopPropagation();
    const target = event.target as HTMLDivElement;

    const action = {
      type: target.dataset.action as string,
      payload: target.dataset.payload,
      order: target.dataset.order,
      title: target.dataset.title,
      params: params || menu.params,
    };

    // info 终端走定制逻辑
    const result = await onContextMenuChange(
      menu.opts as ContextMenuKeys,
      action
    );

    if (!result) {
      if (action.type) {
        if (action.type != (action.type as string).toUpperCase()) {
          const handleAction = Actions[
            action.type as keyof typeof Actions
          ] as (payload: string | undefined, currentMenu: typeof menu) => void;
          handleAction(action.payload, menu);
        } else {
          dispatch(action);
        }
      }
    }
    dispatch({ type: 'MENUHIDE' });
  };

  const menuObj = (data: any[]) => {
    const mNode: ReactNode[] = [];
    data.map((opt, i) => {
      const customPayload = {
        [ContextMenuKeys.Terminal]: menu.projectId,
      };

      const payload =
        customPayload[menu.opts as keyof typeof customPayload] || opt.payload;

      if (opt.type == 'hr') {
        mNode.push(<div key={i} className="menuhr"></div>);
      } else {
        mNode.push(
          <div
            key={i}
            className="menuopt"
            data-dsb={opt.dsb}
            onClick={
              !opt.opts ? (e) => clickDispatch(e, opt.params) : undefined
            }
            data-action={opt.action}
            data-order={opt.order}
            data-title={opt.name}
            data-payload={payload}
          >
            {menuData.ispace != false ? (
              <div className="spcont">
                {opt.icon && opt.type == 'svg' ? (
                  <Icon icon={opt.icon} width={16} />
                ) : null}
                {opt.icon && opt.type == 'fa' ? (
                  <Icon fafa={opt.icon} width={16} />
                ) : null}
                {opt.icon && opt.type == null ? (
                  <Icon src={opt.icon} width={16} />
                ) : null}
              </div>
            ) : null}
            <div className="nopt">{opt.name}</div>
            {opt.opts ? (
              <Icon
                className="micon rightIcon"
                fafa="faChevronRight"
                width={10}
                color="#999"
              />
            ) : null}
            {opt.dot ? (
              <Icon
                className="micon dotIcon"
                fafa="faCircle"
                width={4}
                height={4}
              />
            ) : null}
            {opt.check ? (
              <Icon
                className="micon checkIcon"
                fafa="faCheck"
                width={8}
                height={8}
              />
            ) : null}
            {opt.opts ? (
              <div
                className="minimenu  win11Scroll"
                style={{
                  minWidth: menuData.secwid,
                  maxHeight: 300,
                  overflowY: 'auto',
                }}
              >
                {menuObj(opt.opts)}
              </div>
            ) : null}
          </div>
        );
      }
    });

    return mNode;
  };

  return (
    <Wrapper
      className="actmenu"
      id="actmenu"
      style={{
        ...(abpos as CSSProperties),
        width: menuData.width,
      }}
      data-hide={menu.hide}
      data-left={isLeft}
    >
      <Spinner loading={loading}>
        <div>{menuObj(menus) as ReactNode}</div>
      </Spinner>
    </Wrapper>
  );
};

export default ActMenu;

const Wrapper = styled.div`
  --prefix: MENU;
`;
