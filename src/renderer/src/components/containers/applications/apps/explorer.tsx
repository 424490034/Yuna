import React, { useState, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { Icon, Image, ToolBar } from '../../../General';
import { dispatchAction, handleFileOpen } from '../../../../utils';
import { AllReducers } from '../../../../reducers';
import './assets/fileexpo.scss';

type NavTitleProps = {
  icon?: string;
  title: string;
  isize?: number;
  action?: string | null;
  payload?: string | null;
};

const NavTitle: React.FC<NavTitleProps> = ({
  icon,
  title,
  isize,
  action,
  payload,
}) => {
  const src = icon || 'folder';

  return (
    <div
      className="navtitle flex prtclk"
      data-action={action}
      data-payload={payload}
      onClick={dispatchAction}
    >
      <Icon
        className="mr-1"
        src={'win/' + src + '-sm'}
        width={isize || 16}
      />
      <span>{title}</span>
    </div>
  );
};

type FolderDropProps = {
  dir: string;
};

type FileNode = {
  id: string;
  name: string;
  type: string;
  info: { icon: string };
  data: FileNode[];
  host?: FileNode;
};

type FilesState = {
  cdir: string;
  cpath: string;
  hist: unknown[];
  hid: number;
  view: number;
  data: {
    special: Record<string, string | undefined>;
    getId: (id: string) => FileNode;
  };
};

const FolderDrop: React.FC<FolderDropProps> = ({ dir }) => {
  const files = useSelector(
    (state: AllReducers) => state.files as unknown as FilesState,
  );
  const folder = files.data.getId(dir);

  return (
    <>
      {folder.data &&
        folder.data.map((item) =>
          item.type == 'folder' ? (
            <Dropdown
              key={item.id}
              icon={item.info && item.info.icon}
              title={item.name}
              notoggle={item.data.length == 0}
              dir={item.id}
            />
          ) : null,
        )}
    </>
  );
};

type DropdownProps = {
  icon?: string;
  title: string;
  isize?: number;
  action?: string;
  payload?: string;
  dir?: string;
  spid?: string;
  pinned?: boolean;
  notoggle?: boolean;
  isDropped?: boolean;
  children?: React.ReactNode;
};

const Dropdown: React.FC<DropdownProps> = (props) => {
  const [open, setOpen] = useState(props.isDropped != null);
  const special = useSelector(
    (state: AllReducers) =>
      (state.files as unknown as FilesState).data.special,
  );
  const fid = props.spid ? special[props.spid] : props.dir;
  const toggle = () => setOpen(!open);

  return (
    <div className="dropdownmenu">
      <div className="droptitle">
        {!props.notoggle ? (
          <Icon
            className="arrUi"
            fafa={open ? 'faChevronDown' : 'faChevronRight'}
            width={10}
            onClick={toggle}
            pr
          />
        ) : (
          <Icon className="arrUi opacity-0" fafa="faCircle" width={10} />
        )}
        <NavTitle
          icon={props.icon}
          title={props.title}
          isize={props.isize}
          action={props.action != '' ? props.action || 'FILEDIR' : null}
          payload={fid ?? null}
        />
        {props.pinned != null ? (
          <Icon className="pinUi" src="win/pinned" width={16} />
        ) : null}
      </div>
      {!props.notoggle ? (
        <div className="dropcontent">
          {open ? props.children : null}
          {open && fid != null ? <FolderDrop dir={fid} /> : null}
        </div>
      ) : null}
    </div>
  );
};

export const Explorer = () => {
  const wnapp = useSelector((state: AllReducers) => state.apps.explorer);
  const files = useSelector(
    (state: AllReducers) => state.files as unknown as FilesState,
  );
  const fdata = files.data.getId(files.cdir);
  const [cpath, setPath] = useState(files.cpath);
  const [searchtxt, setShText] = useState('');
  const dispatch = useDispatch();

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) =>
    setPath(e.target.value);
  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) =>
    setShText(e.target.value);

  const handleEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      dispatch({ type: 'FILEPATH', payload: cpath });
    }
  };

  const DirCont = () => {
    const arr: React.ReactNode[] = [];
    let curr: FileNode | undefined = fdata;
    let index = 0;

    while (curr) {
      arr.push(
        <div key={index++} className="dirCont flex items-center">
          <div
            className="dncont"
            onClick={dispatchAction}
            tabIndex={-1}
            data-action="FILEDIR"
            data-payload={curr.id}
          >
            {curr.name}
          </div>
          <Icon className="dirchev" fafa="faChevronRight" width={8} />
        </div>
      );

      curr = curr.host;
    }

    arr.push(
      <div key={index++} className="dirCont flex items-center">
        <div className="dncont" tabIndex={-1}>
          此电脑
        </div>
        <Icon className="dirchev" fafa="faChevronRight" width={8} />
      </div>
    );

    arr.push(
      <div key={index++} className="dirCont flex items-center">
        <Icon
          className="pr-1 pb-px"
          src={'win/' + fdata.info.icon + '-sm'}
          width={16}
        />
        <Icon className="dirchev" fafa="faChevronRight" width={8} />
      </div>
    );

    return (
      <div key={index++} className="dirfbox h-full flex">
        {arr.reverse()}
      </div>
    );
  };

  useEffect(() => {
    setPath(files.cpath);
    setShText('');
  }, [files.cpath]);

  return (
    <div
      className="msfiles floatTab dpShad"
      data-size={wnapp.size}
      data-max={wnapp.max}
      style={{
        ...(wnapp.size == 'cstm' ? wnapp.dim : null),
        zIndex: wnapp.z,
      }}
      data-hide={wnapp.hide}
      id={wnapp.icon + 'App'}
    >
      <ToolBar
        app={wnapp.action}
        icon={wnapp.icon}
        size={wnapp.size}
        name="资源管理器"
      />
      <div className="windowScreen flex flex-col">
        <Ribbon />
        <div className="restWindow flex-grow flex flex-col">
          <div className="sec1">
            <Icon
              className={
                'navIcon hvtheme' + (files.hid == 0 ? ' disableIt' : '')
              }
              fafa="faArrowLeft"
              width={14}
              click="FILEPREV"
              pr
            />
            <Icon
              className={
                'navIcon hvtheme' +
                (files.hid + 1 == files.hist.length ? ' disableIt' : '')
              }
              fafa="faArrowRight"
              width={14}
              click="FILENEXT"
              pr
            />
            <Icon
              className="navIcon hvtheme"
              fafa="faArrowUp"
              width={14}
              click="FILEBACK"
              pr
            />
            <div className="path-bar noscroll" tabIndex={-1}>
              <input
                className="path-field"
                type="text"
                value={cpath}
                onChange={handleChange}
                onKeyDown={handleEnter}
              />
              <DirCont />
            </div>
            <div className="srchbar">
              <Icon className="searchIcon" src="search" width={12} />
              <input
                type="text"
                onChange={handleSearchChange}
                value={searchtxt}
                placeholder="搜索"
              />
            </div>
          </div>
          <div className="sec2">
            <NavPane />
            <ContentArea searchtxt={searchtxt} />
          </div>
          <div className="sec3">
            <div className="item-count text-xs">{fdata.data.length} 项</div>
            <div className="view-opts flex">
              <Icon
                className="viewicon hvtheme p-1"
                click="FILEVIEW"
                payload="5"
                open={files.view == 5}
                src="win/viewinfo"
                width={16}
              />
              <Icon
                className="viewicon hvtheme p-1"
                click="FILEVIEW"
                payload="1"
                open={files.view == 1}
                src="win/viewlarge"
                width={16}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

type ContentAreaProps = {
  searchtxt: string;
};

const ContentArea: React.FC<ContentAreaProps> = ({ searchtxt }) => {
  const files = useSelector(
    (state: AllReducers) => state.files as unknown as FilesState,
  );
  const [selected, setSelect] = useState<string | null>(null);
  const fdata = files.data.getId(files.cdir);
  const dispatch = useDispatch();

  const handleClick = (e: React.MouseEvent<HTMLElement>) => {
    e.stopPropagation();
    setSelect((e.target as HTMLElement).dataset.id ?? null);
  };

  const handleDouble = (e: React.MouseEvent<HTMLElement>) => {
    e.stopPropagation();
    handleFileOpen((e.target as HTMLElement).dataset.id ?? '');
  };

  const emptyClick = () => {
    setSelect(null);
  };

  const handleKey = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key == 'Backspace') {
      dispatch({ type: 'FILEPREV' });
    }
  };

  return (
    <div
      className="contentarea"
      onClick={emptyClick}
      onKeyDown={handleKey}
      tabIndex={-1}
    >
      <div className="contentwrap win11Scroll">
        <div className="gridshow" data-size="lg">
          {fdata.data.map((item, i) => {
            return (
              item.name.includes(searchtxt) && (
                <div
                  key={i}
                  className="conticon hvtheme flex flex-col items-center prtclk"
                  data-id={item.id}
                  data-focus={selected == item.id}
                  onClick={handleClick}
                  onDoubleClick={handleDouble}
                >
                  <Image src={`icon/win/${item.info.icon}`} />
                  <span>{item.name}</span>
                </div>
              )
            );
          })}
        </div>
        {fdata.data.length == 0 ? (
          <span className="text-xs mx-auto">此文件夹为空。</span>
        ) : null}
      </div>
    </div>
  );
};

const NavPane = () => {
  useSelector((state: AllReducers) => state.files);

  return (
    <div className="navpane win11Scroll">
      <div className="extcont">
        <Dropdown icon="star" title="快速访问" action="" isDropped>
          <Dropdown
            icon="down"
            title="下载"
            spid="%downloads%"
            notoggle
            pinned
          />
          <Dropdown icon="user" title="用户" spid="%user%" notoggle pinned />
          <Dropdown
            icon="docs"
            title="文档"
            spid="%documents%"
            notoggle
            pinned
          />
          <Dropdown title="GitHub" spid="%github%" notoggle />
          <Dropdown icon="pics" title="图片" spid="%pictures%" notoggle />
        </Dropdown>
        <Dropdown icon="onedrive" title="OneDrive" spid="%onedrive%" />
        <Dropdown icon="thispc" title="此电脑" action="" isDropped>
          <Dropdown icon="desk" title="桌面" spid="%desktop%" />
          <Dropdown icon="docs" title="文档" spid="%documents%" />
          <Dropdown icon="down" title="下载" spid="%downloads%" />
          <Dropdown icon="music" title="音乐" spid="%music%" />
          <Dropdown icon="pics" title="图片" spid="%pictures%" />
          <Dropdown icon="vid" title="视频" spid="%videos%" />
          <Dropdown icon="disc" title="系统 (C:)" spid="%cdrive%" />
          <Dropdown icon="disk" title="蓝色 (D:)" spid="%ddrive%" />
        </Dropdown>
      </div>
    </div>
  );
};

const Ribbon = () => {
  return (
    <div className="msribbon flex">
      <div className="ribsec">
        <div className="drdwcont flex">
          <Icon src="new" ui width={18} margin="0 6px" />
          <span>新建</span>
        </div>
      </div>
      <div className="ribsec">
        <Icon src="cut" ui width={18} margin="0 6px" />
        <Icon src="copy" ui width={18} margin="0 6px" />
        <Icon src="paste" ui width={18} margin="0 6px" />
        <Icon src="rename" ui width={18} margin="0 6px" />
        <Icon src="share" ui width={18} margin="0 6px" />
      </div>
      <div className="ribsec">
        <div className="drdwcont flex">
          <Icon src="sort" ui width={18} margin="0 6px" />
          <span>排序</span>
        </div>
        <div className="drdwcont flex">
          <Icon src="view" ui width={18} margin="0 6px" />
          <span>查看</span>
        </div>
      </div>
    </div>
  );
};
