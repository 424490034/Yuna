import React, { useCallback, useState } from 'react';
import ReactDiffViewer, { DiffMethod } from 'react-diff-viewer-refined';
import { IconPack } from '../../../../../../../../../../../../../../../../components/Icon';
import { Save } from '@icon-park/react';
import { Color } from '../../../../../../../../../../../../../../../../styles/Color';
import { GitFileFolderType } from '../../../consts/gitFileFolderType';
import styled, { CSSProperties } from 'styled-components';
import { FontSize } from '../../../../../../../../../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../../../../../../../../../styles/FontWeight';
import { BasicsCSSTransition } from '../../../../../../../../../../../../../../../../components/basicsCSSTransition';
import { Checkbox, Tooltip } from 'antd';
import { copyText } from '../../../../../../../../../../../../../../../../utils/copy';
import { useMessage } from '../../../../../../../../../../../../../../../../hooks/useMessage';

type ReactDiffProps = {
  filePath: string;
  oldContent: string;
  newContent: string;
  outType: GitFileFolderType;
  additions?: number;
  deletions?: number;
  fileType: string;
  id?: string;
  style?: CSSProperties;
};

//样式
const newStyles = {
  variables: {
    dark: {
      highlightBackground: '#fefed5',
      highlightGutterBackground: '#ffcd3c',
    },
  },
  line: {
    padding: '10px 2px',
    '&:hover': {
      background: '#eee',
    },
  },
  contentText: {
    width: '390px',
  },
};

export const ReactDiff = ({
  filePath,
  oldContent,
  newContent,
  outType,
  additions,
  deletions,
  fileType,
  id,
  style,
}: ReactDiffProps) => {
  const { success } = useMessage();
  const [isShow, setIsShow] = useState(true);

  const handleCopy = useCallback(() => {
    copyText(filePath);

    success('复制成功');
  }, [filePath, success]);

  const highlightSyntax = (str: string) => {
    if (!str) {
      return <></>;
    }

    return (
      <pre
        style={{ display: 'inline' }}
        dangerouslySetInnerHTML={{
          __html: window.Prism.highlight(
            str,
            window.Prism.languages.javascript
          ),
        }}
      />
    );
  };
  return (
    <Wrapper id={id} style={style}>
      <TitleWrapper>
        <IconPack
          Comp={Save}
          color={Color.TextColor}
          size={16}
          style={{
            marginRight: 8,
          }}
        />

        <Tooltip title={filePath} placement="topLeft">
          <Title onClick={handleCopy}>{filePath}</Title>
        </Tooltip>
        <Action>
          {additions && <AddWrapper>+{additions}</AddWrapper>}
          {!!deletions && deletions > 0 && (
            <DeleteWrapper>-{deletions}</DeleteWrapper>
          )}
          <StyledCheckout
            checked={isShow}
            onChange={(e) => setIsShow(e.target.checked)}
            style={{
              background: isShow ? 'rgba(56, 139, 253, 0.1)' : undefined,
            }}
          >
            {isShow ? '收起' : '展开'}
          </StyledCheckout>
        </Action>
      </TitleWrapper>
      <BodyWrapper className="win11Scroll">
        <BasicsCSSTransition show={isShow} model="bottom">
          {fileType === 'image' ? (
            <ImageWrapper>二进制文件 Binary File</ImageWrapper>
          ) : (
            <ReactDiffViewer
              oldValue={oldContent}
              newValue={newContent}
              styles={newStyles}
              splitView={outType === GitFileFolderType.Tile}
              compareMethod={DiffMethod.LINES}
              showDiffOnly={true} //对比结果相同是是否隐藏(true隐藏false不隐藏)
              codeFoldMessageRenderer={(num) => (
                <span>展开隐藏的 {num} 行...</span>
              )}
              renderContent={highlightSyntax}
            />
          )}
        </BasicsCSSTransition>
      </BodyWrapper>
    </Wrapper>
  );
};

const ImageWrapper = styled.div`
  height: 30px;
  text-align: center;
  line-height: 30px;
  color: ${Color.TextColor};
`;

const Title = styled.div`
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
`;

const AddWrapper = styled.div`
  border: 1px solid #b4e2b4;
  border-radius: 5px 0 0 5px;
  color: #399839;
  padding: 2px;
  text-align: right;
  vertical-align: middle;
  min-width: 24px;
  font-size: 14px;
  font-weight: 400;
  margin-right: 2px;
`;

const DeleteWrapper = styled.div`
  border: 1px solid #e9aeae;
  border-radius: 0 5px 5px 0;
  color: #c33;
  padding: 2px;
  text-align: right;
  vertical-align: middle;
  min-width: 24px;
  font-size: 14px;
  font-weight: 400;
  margin-right: 2px;
`;

const Action = styled.div`
  display: flex;
`;

const StyledCheckout = styled(Checkbox)`
  margin-left: 8px;
  border: 1px solid ${Color.White};
  padding-left: 8px;
  color: ${Color.TextColor};
  border-radius: 8px;
  transition: all 0.5s;
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Regular};
  &:hover {
    border: 1px solid #eee;
    transition: all 0.5s;
    background-color: rgba(56, 139, 253, 0.1);
  }
`;

const TitleWrapper = styled.div`
  width: 100%;
  height: 50px;
  position: sticky;
  top: 0px;
  left: 0;
  right: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  background-color: #f7f7f7;
  color: ${Color.TextColor};
  padding: 0 24px;
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Bold};
  width: calc(100%);
  padding-right: 12px;
`;

const Wrapper = styled.div`
  margin-bottom: 24px;
  width: 100%;

  code[class*='language-'],
  pre[class*='language-'] {
    color: #000;
    background: 0 0;
    text-shadow: 0 1px #fff;
    font-family: Consolas, Monaco, 'Andale Mono', 'Ubuntu Mono', monospace;
    font-size: 1em;
    text-align: left;
    white-space: pre;
    word-spacing: normal;
    word-break: normal;
    word-wrap: normal;
    line-height: 1.5;
    -moz-tab-size: 4;
    -o-tab-size: 4;
    tab-size: 4;
    -webkit-hyphens: none;
    -moz-hyphens: none;
    -ms-hyphens: none;
    hyphens: none;
  }
  code[class*='language-'] ::-moz-selection,
  code[class*='language-']::-moz-selection,
  pre[class*='language-'] ::-moz-selection,
  pre[class*='language-']::-moz-selection {
    text-shadow: none;
    background: #b3d4fc;
  }
  code[class*='language-'] ::selection,
  code[class*='language-']::selection,
  pre[class*='language-'] ::selection,
  pre[class*='language-']::selection {
    text-shadow: none;
    background: #b3d4fc;
  }
  @media print {
    code[class*='language-'],
    pre[class*='language-'] {
      text-shadow: none;
    }
  }
  pre[class*='language-'] {
    padding: 1em;
    margin: 0.5em 0;
    overflow: auto;
  }
  :not(pre) > code[class*='language-'],
  pre[class*='language-'] {
    background: #f5f2f0;
  }
  :not(pre) > code[class*='language-'] {
    padding: 0.1em;
    border-radius: 0.3em;
    white-space: normal;
  }
  .token.cdata,
  .token.comment,
  .token.doctype,
  .token.prolog {
    color: #708090;
  }
  .token.punctuation {
    color: #999;
  }
  .token.namespace {
    opacity: 0.7;
  }
  .token.boolean,
  .token.constant,
  .token.deleted,
  .token.number,
  .token.property,
  .token.symbol,
  .token.tag {
    color: #905;
  }
  .token.attr-name,
  .token.builtin,
  .token.char,
  .token.inserted,
  .token.selector,
  .token.string {
    color: #690;
  }
  .language-css .token.string,
  .style .token.string,
  .token.entity,
  .token.operator,
  .token.url {
    color: #9a6e3a;
    background: hsla(0, 0%, 100%, 0.5);
  }
  .token.atrule,
  .token.attr-value,
  .token.keyword {
    color: #07a;
  }
  .token.class-name,
  .token.function {
    color: #dd4a68;
  }
  .token.important,
  .token.regex,
  .token.variable {
    color: #e90;
  }
  .token.bold,
  .token.important {
    font-weight: 700;
  }
  .token.italic {
    font-style: italic;
  }
  .token.entity {
    cursor: help;
  }

  .css-cnnxkz-diff-added pre {
    width: 100%;
  }
`;

const BodyWrapper = styled.div`
  width: 100%;
  overflow: auto;
`;
