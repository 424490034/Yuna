import React from 'react';
import { useDispatch } from 'react-redux';

type MoveSizeProps = {
  app?: string;
};
const MoveSize = ({ app }: MoveSizeProps) => {
  const dispatch = useDispatch();

  let posP = [0, 0],
    dimP = [0, 0],
    posM = [0, 0],
    wnapp: HTMLElement | null = null,
    op: string | number | undefined = 0,
    vec = ['0', '0'];
  const toolDrag = (e: React.MouseEvent<HTMLDivElement, MouseEvent>) => {
    e = e || window.event;
    e.preventDefault();
    posM = [e.clientY, e.clientX];
    op = e.currentTarget.dataset.op;

    if (op && +op === 0) {
      wnapp =
        e.currentTarget.parentElement &&
        e.currentTarget.parentElement.parentElement;
    } else {
      vec = e.currentTarget.dataset?.vec?.split(',') as string[];
      wnapp =
        e.currentTarget.parentElement &&
        e.currentTarget.parentElement.parentElement &&
        e.currentTarget.parentElement.parentElement.parentElement;
    }

    if (wnapp) {
      wnapp.classList.add('notrans');
      wnapp.classList.add('z9900');
      posP = [wnapp.offsetTop, wnapp.offsetLeft];
      dimP = [
        parseFloat(window.getComputedStyle(wnapp).height.replaceAll('px', '')),
        parseFloat(window.getComputedStyle(wnapp).width.replaceAll('px', '')),
      ];
    }

    document.onmouseup = closeDrag;
    document.onmousemove = eleDrag;
  };

  const setPos = (pos0: number, pos1: number) => {
    if (!wnapp) {
      return;
    }
    wnapp.style.top = pos0 + 'px';
    wnapp.style.left = pos1 + 'px';
  };

  const setDim = (dim0: number, dim1: number) => {
    if (!wnapp) {
      return;
    }
    wnapp.style.height = dim0 + 'px';
    wnapp.style.width = dim1 + 'px';
  };

  const eleDrag = (e: MouseEvent) => {
    e = e || window.event;
    e.preventDefault();

    let pos0 = posP[0] + e.clientY - posM[0],
      pos1 = posP[1] + e.clientX - posM[1],
      dim0 = dimP[0] + +vec[0] * (e.clientY - posM[0]),
      dim1 = dimP[1] + +vec[1] * (e.clientX - posM[1]);

    if (op == 0) setPos(pos0, pos1);
    else {
      dim0 = Math.max(dim0, 320);
      dim1 = Math.max(dim1, 320);
      pos0 = posP[0] + Math.min(+vec[0], 0) * (dim0 - dimP[0]);
      pos1 = posP[1] + Math.min(+vec[1], 0) * (dim1 - dimP[1]);
      setPos(pos0, pos1);
      setDim(dim0, dim1);
    }
  };

  const closeDrag = () => {
    if (!wnapp) {
      return;
    }
    document.onmouseup = null;
    document.onmousemove = null;

    wnapp.classList.remove('notrans');
    wnapp.classList.remove('z9900');

    const action = {
      type: app,
      payload: 'resize',
      dim: {
        width: window.getComputedStyle(wnapp).width,
        height: window.getComputedStyle(wnapp).height,
        top: window.getComputedStyle(wnapp).top,
        left: window.getComputedStyle(wnapp).left,
      },
    };

    dispatch(action);
  };
  return (
    <>
      <div className="resizecont topone">
        <div className="flex">
          <div
            className="conrsz cursor-nw-resize"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="-1,-1"
          ></div>
          <div
            className="edgrsz cursor-n-resize wdws"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="-1,0"
          ></div>
          <div
            className="conrsz cursor-ne-resize"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="-1,1"
          ></div>
        </div>
      </div>
      <div className="resizecont leftone">
        <div className="h-full">
          <div
            className="edgrsz cursor-w-resize hdws"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="0,-1"
          ></div>
        </div>
      </div>
      <div className="resizecont rightone">
        <div className="h-full">
          <div
            className="edgrsz cursor-w-resize hdws"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="0,1"
          ></div>
        </div>
      </div>
      <div className="resizecont bottomone">
        <div className="flex">
          <div
            className="conrsz cursor-ne-resize"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="1,-1"
          ></div>
          <div
            className="edgrsz cursor-n-resize wdws"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="1,0"
          ></div>
          <div
            className="conrsz cursor-nw-resize"
            data-op="1"
            onMouseDown={toolDrag}
            data-vec="1,1"
          ></div>
        </div>
      </div>
    </>
  );
};

export default MoveSize;
