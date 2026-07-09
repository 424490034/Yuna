import React, { CSSProperties } from 'react';
import { useSelector } from 'react-redux';
import { Icon, LazyComponent } from '../General';
import './widget.scss';
import { AllReducers } from '../../reducers';

/**
 * 小组件 CSS 变量
 */
type WidgetStyle = CSSProperties & Record<`--${string}`, string>;

export const WidPane = () => {
  const widget = useSelector((state: AllReducers) => state.widpane);
  const theme = useSelector((state: AllReducers) => state.setting.person.theme);
  const getRandom = React.useCallback(() => {
    if (theme == 'light')
      return `hsl(${Math.floor(Math.random() * 360)}deg 36% 84%)`;
    if (theme == 'dark')
      return `hsl(${Math.floor(Math.random() * 360)}deg 36% 16%)`;
    return `hsl(${Math.floor(Math.random() * 360)}deg 36% 50%)`;
  }, [theme]);

  return (
    <div
      className="widPaneCont"
      data-hide={widget.hide}
      style={{ '--prefix': 'WIDG' } as WidgetStyle}
    >
      <LazyComponent show={!widget.hide}>
        <div className="WidPane win11Scroll">
          <div className="widtop">
            <Icon fafa="faEllipsisH" width={12} />
          </div>
          <div className="widTime">
            {new Date().toLocaleTimeString('zh-CN', {
              hour: 'numeric',
              minute: '2-digit',
            })}
          </div>
          <div className="widgetCont">
            <div className="topWidgets">
              <div className="weatherCont ltShad">
                <div className="wthtop">
                  <Icon src="weather" width={18} /> <span>天气</span>
                </div>
                <div className="wthcity">
                  <Icon fafa="faMapMarkerAlt" width={8} />
                  {widget.data.weather.city}, {widget.data.weather.country}
                </div>
                <div className="wthInfo">
                  <div className="wthTemp">
                    <Icon
                      src={`https://www.metaweather.com/static/img/weather/png/64/${widget.data.weather.icon}.png`}
                      ext
                      width={32}
                    />
                    <div className="wthdeg">{widget.data.weather.temp}</div>
                    <div className="wthunit">ºC</div>
                  </div>
                  <div className="moreWinfo">
                    <div className="wcontext">{widget.data.weather.wstate}</div>
                    <div className="rainProb">
                      <div className="chanceOfRain">
                        <Icon fafa="faTint" width={10} />
                        {widget.data.weather.rain}%
                      </div>
                      <div className="chanceOfRain">
                        <Icon fafa="faWind" width={10} />
                        {widget.data.weather.wind}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="weekWthCont">
                  {widget.data.weather.days.map((item, i) => {
                    return (
                      <div key={i} className="weekDay">
                        <div>{i == 0 ? '今天' : item.day}</div>
                        <Icon
                          src={`https://www.metaweather.com/static/img/weather/png/64/${item.icon}.png`}
                          ext
                          width={24}
                        />

                        <div className="tempCont">{item.min}º</div>
                        <div className="tempCont">{item.max}º</div>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="shortCont">
                <div className="short0 ltShad">
                  <div className="shName">财经 | 市场</div>
                  <div className="shEntry">
                    <div className="stockName">
                      <Icon src="google" ui width={12} />
                      <div className="stName">GOOGL</div>
                    </div>
                    <div className="stockValue">
                      <div>{widget.data.stock[0][0]}</div>
                      <div
                        className="stRes"
                        data-pos={widget.data.stock[0][2] == 1}
                      >
                        {widget.data.stock[0][2] ? '+' : '-'}
                        {widget.data.stock[0][1]}%
                      </div>
                    </div>
                  </div>
                  <div className="shEntry">
                    <div className="stockName">
                      <Icon src="tesla" ui width={12} />
                      <div className="stName">TSLA</div>
                    </div>
                    <div className="stockValue">
                      <div>{widget.data.stock[1][0]}</div>
                      <div
                        className="stRes"
                        data-pos={widget.data.stock[1][2] == 1}
                      >
                        {widget.data.stock[1][2] ? '+' : '-'}
                        {widget.data.stock[1][1]}%
                      </div>
                    </div>
                  </div>
                </div>
                <div
                  className="short1 ltShad"
                  style={{
                    '--afterBack': `url(${
                      widget.data.event.pages[0].thumbnail &&
                      widget.data.event.pages[0].thumbnail.source
                    })`,
                    backgroundImage: `url(${
                      widget.data.event.pages[0].thumbnail &&
                      widget.data.event.pages[0].thumbnail.source
                    })`,
                  } as WidgetStyle}
                >
                  <div className="shName">
                    <div className="flex">
                      <Icon fafa="faLandmark" width={8} />
                      &nbsp;历史上的今天
                    </div>
                    <div>{widget.data.date}</div>
                  </div>
                  <div className="infotextCont">
                    <div className="dayInfo">{widget.data.event.text}</div>
                    <a
                      href={
                        widget.data.event.pages[0].content_urls.desktop.page
                      }
                      rel="noopener noreferrer"
                      target="_blank"
                      className="wikiref"
                    >
                      在维基上查看更多
                    </a>
                  </div>
                </div>
              </div>
            </div>
            <div className="newsCont">
              <div className="topStories ltShad">
                <div className="topNewsText">头条新闻</div>
                <div className="topNewsCont">
                  {[...widget.data.news].splice(0, 4).map((article, i) => {
                    return (
                      <div className="tpNews" key={i}>
                        <div className="tpSource">{article.source.name}</div>
                        <div className="tpArticle">{article.title}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="allNewsCont">
                {[...widget.data.news]
                  .splice(4, widget.data.news.length)
                  .map((article, i) => {
                    return (
                      <a
                        className="articleCont ltShad"
                        target="_blank"
                        style={{
                          '--backgrad': getRandom(),
                          backgroundImage: `url(${article.urlToImage})`,
                        } as WidgetStyle}
                        href={article.url}
                        rel="noopener noreferrer"
                        key={i}
                      >
                        <div className="tpNews">
                          <div className="tpSource">{article.source.name}</div>
                          <div className="tpArticle">{article.title}</div>
                          {i % 5 == 4 ? (
                            <div className="tpdesc">{article.content}</div>
                          ) : null}
                        </div>
                      </a>
                    );
                  })}
              </div>
            </div>
          </div>
        </div>
      </LazyComponent>
    </div>
  );
};
