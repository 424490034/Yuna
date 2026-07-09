import React from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Icon, ToolBar } from '../../../General';
import countries from './assets/countrylist.json';
import './assets/getstarted.scss';
import { useState } from 'react';
import LangSwitch from './assets/Langswitch';
import { AllReducers } from '../../../../reducers';

export const Getstarted = () => {
  const wnapp = useSelector((state: AllReducers) => state.apps.getstarted);
  const dispatch = useDispatch();
  const tasks = useSelector((state: AllReducers) => state.taskbar);

  const [pageNo, setPageNo] = useState(1);
  const nextPage = () => (pageNo !== 6 ? setPageNo(pageNo + 1) : null);

  const changUserName = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newName = e.target.value;
    dispatch({
      type: 'STNGSETV',
      payload: {
        path: 'person.name',
        value: newName,
      },
    });
  };

  return (
    <div
      className="getstarted floatTab dpShad"
      data-size={wnapp.size}
      data-max={wnapp.max}
      style={{ ...(wnapp.size == 'cstm' ? wnapp.dim : null), zIndex: wnapp.z }}
      data-hide={wnapp.hide}
      id={wnapp.icon + 'App'}
    >
      <ToolBar
        app={wnapp.action}
        icon={wnapp.icon}
        size={wnapp.size}
        name="开始使用"
      />
      <div className="windowScreen flex flex-col" data-dock="true">
        <div className="restWindow flex-grow flex flex-col">
          <div className="inner_fill_setup">
            {pageNo === 1 ? (
              <>
                <div className="left">
                  <img
                    alt="左侧图片"
                    id="left_img"
                    src="img/oobe/window11_oobe_region.png"
                  />
                </div>
                <div className="right">
                  <div className="header">
                    国家
                    <br />
                    <div className="header_sml"></div>
                  </div>
                  <div className="list_oobe mt-4 win11Scroll">
                    {countries.map((e, i) => {
                      return (
                        <div key={i} className="list_oobe_opt">
                          {e}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : null}
            {pageNo === 2 ? (
              <>
                <div className="left">
                  <img
                    id="left_img"
                    src="img/oobe/window11_oobe_keyb_layout.png"
                  />
                </div>
                <div className="right">
                  <div className="header">输入法</div>
                  <div className="list_oobe mt-4 win11Scroll">
                    <LangSwitch />
                  </div>
                </div>
              </>
            ) : null}
            {pageNo === 3 ? (
              <>
                <div className="left">
                  <img id="left_img" src="img/oobe/window11_oobe_update.png" />
                </div>
                <div className="right align">
                  <img id="loader" src="img/oobe/window11_oobe_region.png" />
                  正在检查更新…
                </div>
              </>
            ) : null}
            {pageNo === 4 ? (
              <>
                <div className="left">
                  <img id="left_img" src="img/oobe/window11_oobe_name.png" />
                </div>
                <div className="right">
                  <div className="header mb-2">给你的电脑命名</div>
                  <div className="header_sml">
                    使用一个独特且易于识别的名称，方便从其他设备连接到它。
                    命名后电脑将会重启。
                  </div>
                  <div className="OOBE_input">
                    <input
                      type="text"
                      placeholder="名称"
                      id="OOBE_input"
                      onChange={changUserName}
                    />
                  </div>
                  <div className="text_sml_black">
                    不超过 15 个字符 <br />
                    不允许空格或以下特殊字符：
                    <br />
                    &quot;/\ [ ] : | &lt; &gt;+ = ; , ?
                  </div>
                </div>
              </>
            ) : null}
            {pageNo === 5 ? (
              <>
                <div className="left">
                  <img id="left_img" src="img/oobe/window11_oobe_wifi.png" />
                </div>
                <div className="right">
                  <div className="header">
                    连接到网络
                    <div className="header_sml">
                      需要互联网连接才能继续设置设备。连接后将获取最新功能和安全更新。
                    </div>
                    <div className="ethernet_list">
                      <div className="list_oobe_opt_wifi">
                        <i id="connection" className="bx bx-desktop"></i>{' '}
                        <div className="ethernet_list_opt_inr">
                          <div className="text_sml_black_wifi">以太网 01</div>
                          <div className="header_sml_wifi">未连接</div>
                        </div>
                      </div>
                      <div className="list_oobe_opt"></div>
                      <div className="list_oobe_opt"></div>
                    </div>
                    <div className="text_sml_black">连接遇到问题？</div>
                    <div className="header_sml">
                      如需排障提示，请使用其他设备访问 aka.ms/networksetup
                    </div>
                  </div>
                </div>
              </>
            ) : null}
            {pageNo === 6 ? (
              <>
                <div className="left">
                  <img id="left_img" src="img/oobe/window11_oobe_update.png" />
                </div>
                <div className="right">
                  <div className="header mb-8">设置已完成。</div>
                  <div>现在可以关闭此窗口。</div>
                </div>
              </>
            ) : null}

            <div className="yes_button base" onClick={nextPage}>
              下一步
            </div>
          </div>

          <div className="setup_settings">
            <img
              alt="accessibility"
              className="mr-4 acsblty"
              src="img/oobe/window11_oobe_accessibility.png"
              width={16}
            />
            <Icon
              className="taskIcon"
              src={`audio${tasks.audio}`}
              ui
              width={16}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
