import React, { CSSProperties, useCallback, useEffect, useState } from 'react';
import { useDebouncedCallback } from 'use-debounce';
import { Drawer } from '../../../../../../../../../../../../../../../../components/Drawer';
import { Commit } from '../../../../../../../../../../../../../../utils/gitCommit';
import { useProjectCommitDiffInfo } from '../../../../../../../../../../../../../../apis/git';
import { ProjectDetail } from '../../../../../../../../../../../../../../../../../../main/utils/nodeServer/server/project/newBasicsInfo/detail';
import styled from 'styled-components';
import { Spinner } from '../../../../../../../../../../../../../../../../components/Spinner';
import { GitFileFolderType } from '../../../consts/gitFileFolderType';
import { FileFilter } from '../../GitInfoFilter/FileFilter';
import { IconPack } from '../../../../../../../../../../../../../../../../components/Icon';
import {
  ArrowCircleLeft,
  ArrowCircleRight,
  FullScreenOne,
  MoreTwo,
  OffScreenOne,
} from '@icon-park/react';
import { Color } from '../../../../../../../../../../../../../../../../styles/Color';
import { Tooltip, Checkbox, Popover } from 'antd';
import { DiffCard } from './DiffCard';
import { ReactDiff } from './ReactDiff';
import VirtualList from '../../../../../../../../../../../../../../../../components/VList';
import { useWindowWrapperConfigContext } from '../../../../../../../../../../../../../../../../providers/windowWrapperConfig';

type CommitDiffDrawerProps = {
  open: boolean;
  onClose: () => void;
  commitData: Commit;
  projectModel: ProjectDetail;
  onTop?: (hash: string) => void;
  onBottom?: (hash: string) => void;
};

export const CommitDiffDrawer = ({
  open,
  onClose,
  commitData,
  projectModel,
  onTop,
  onBottom,
}: CommitDiffDrawerProps) => {
  const { contentHeight, contentWidth } = useWindowWrapperConfigContext();

  const [isCompatibleMode, setCompatibleMode] = useState(false);

  const [{ loading, data }, refresh] = useProjectCommitDiffInfo();

  const [outputType, setOutputType] = useState<GitFileFolderType>(
    GitFileFolderType.Info,
  );

  const [width, setWidth] = useState('70%');

  const [bodyHeight, setBodyHeight] = useState(400);

  const handleGetDiff = useCallback(async () => {
    const { data } = await refresh({
      data: {
        id: projectModel.id,
        commitHash: commitData.hash,
      },
    });

    setCompatibleMode(!data?.diffs);
  }, [commitData.hash, projectModel.id, refresh]);

  useEffect(() => {
    if (open) {
      handleGetDiff();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, commitData]);

  const handleOutputType = useCallback(
    (type: GitFileFolderType) => {
      setOutputType(type);
      if (!data?.diffs) {
        handleGetDiff();
      }
    },
    [data?.diffs, handleGetDiff],
  );

  const handleUpdateBodyHeight = useDebouncedCallback(
    (num: number) => {
      setBodyHeight(num);
    },
    300,
    {
      leading: false,
      trailing: true,
    },
  );

  useEffect(() => {
    if (open) {
      const dom = document.querySelector(
        '#commit-diff-drawer .ant-drawer-body',
      );

      if (dom && dom.clientHeight) {
        const bodyHeight = dom?.clientHeight - 94;
        handleUpdateBodyHeight(bodyHeight);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, contentHeight, contentWidth]);

  const popoverContent = (
    <div
      dangerouslySetInnerHTML={{
        __html: ` ${commitData.message}\n ${commitData.messageBody}`.replaceAll(
          '\n',
          '<br />',
        ),
      }}
    ></div>
  );
  return (
    <Drawer
      title={commitData.message}
      open={open}
      onClose={onClose}
      width={width}
      destroyOnHidden
      id="commit-diff-drawer"
    >
      <Spinner
        loading={loading}
        style={{
          position: 'relative',
        }}
      >
        <HeaderWrapper>
          <NameWrapper>
            提交人: {commitData.authorName}
            {commitData.messageBody && (
              <Popover content={popoverContent} placement="topLeft">
                <div
                  style={{
                    display: 'flex',
                  }}
                >
                  <IconPack
                    Comp={MoreTwo}
                    style={{
                      cursor: 'pointer',
                      marginLeft: 8,
                    }}
                  />
                </div>
              </Popover>
            )}
            {onTop && (
              <Tooltip title="上一条提交">
                <IconPack
                  Comp={ArrowCircleLeft}
                  color={Color.DisableColor}
                  style={{
                    cursor: 'pointer',
                    marginLeft: 8,
                  }}
                  onClick={() => onTop(commitData.hash)}
                />
              </Tooltip>
            )}
            {onBottom && (
              <Tooltip title="下一条提交">
                <IconPack
                  Comp={ArrowCircleRight}
                  color={Color.DisableColor}
                  style={{
                    cursor: 'pointer',
                    marginLeft: 8,
                  }}
                  onClick={() => onBottom(commitData.hash)}
                />
              </Tooltip>
            )}
            {width === '70%' ? (
              <Tooltip title="抽屉最大化">
                <IconPack
                  Comp={FullScreenOne}
                  color={Color.DisableColor}
                  style={{
                    cursor: 'pointer',
                    marginLeft: 8,
                  }}
                  onClick={() => setWidth('100%')}
                />
              </Tooltip>
            ) : (
              <Tooltip title="抽屉最小化">
                <IconPack
                  Comp={OffScreenOne}
                  color={Color.DisableColor}
                  style={{
                    cursor: 'pointer',
                    marginLeft: 8,
                  }}
                  onClick={() => setWidth('70%')}
                />
              </Tooltip>
            )}
          </NameWrapper>
          <div className="flex items-center justify-items-end">
            <FileFilter
              fileFilterKey={outputType}
              onFileFilterChange={handleOutputType}
            />
            {!!data?.diffs && (
              <StyledCheckout
                checked={isCompatibleMode}
                onChange={(e) => setCompatibleMode(e.target.checked)}
              >
                兼容模式
              </StyledCheckout>
            )}
          </div>
        </HeaderWrapper>
        <>
          {data?.diffs && !isCompatibleMode ? (
            <>
              <VirtualList
                key={`${data.diffs.length} + DiffVirtualList + ${bodyHeight}`}
                height={bodyHeight}
                total={data.diffs.length}
                estimateRowHeight={50}
                bufferSize={5}
                rowRenderer={(index: number, styleData: CSSProperties) => {
                  const item = data?.diffs?.[index];
                  if (!item) {
                    return <div />;
                  }
                  const {
                    filePath,
                    oldContent,
                    newContent,
                    additions,
                    deletions,
                    type,
                  } = item;

                  return (
                    <ReactDiff
                      style={styleData}
                      id={`item-${index}`}
                      key={filePath}
                      filePath={filePath}
                      oldContent={oldContent}
                      newContent={newContent}
                      outType={outputType}
                      additions={additions}
                      deletions={deletions}
                      fileType={type}
                    />
                  );
                }}
              />
            </>
          ) : data?.html ? (
            <DiffWrapper>
              <DiffCard outType={outputType} html={loading ? '' : data.html} />
            </DiffWrapper>
          ) : (
            <></>
          )}
        </>
      </Spinner>
    </Drawer>
  );
};

const HeaderWrapper = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 24px;
  position: sticky;
  top: -24px;
  left: 0;
  min-height: 43px;
  background: ${Color.White};
  z-index: 5;
  margin: 0 -24px;
`;

const NameWrapper = styled.div`
  display: flex;
  align-items: center;
`;

const StyledCheckout = styled(Checkbox)`
  margin-left: 8px;
`;

const DiffWrapper = styled.div`
  .d2h-file-wrapper {
    position: relative;
    min-height: 35px;
  }
  .d2h-file-header.d2h-sticky-header {
    position: sticky !important;
    left: 0;
    right: 0;
    top: 22px;
  }
  .d2h-file-name {
    user-select: auto;
    cursor: pointer;
    color: ${Color.Primary};
  }

  .d2h-file-name-wrapper {
    width: calc(100% - 75px);
    padding-right: 12px;
  }

  .d2h-file-diff {
    padding-top: 0;
  }
  .d2h-d-none {
    padding-top: 0px !important;
  }
`;
