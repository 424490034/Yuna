/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image } from 'antd';
import * as THREE from './lib/three.module';
import { OrbitControls } from './lib/OrbitControls';
import { EffectComposer } from './lib/EffectComposer';
import { RenderPass } from './lib/RenderPass';
import { UnrealBloomPass } from './lib/UnrealBloomPass';
import { ShaderPass } from './lib/ShaderPass';
import { CopyShader } from './lib/CopyShader';
import { range } from './utils/range';
import { node } from './utils/node';
import { randomRange } from './utils/randomRange';
import { Triangle } from './utils/Triangle';
import styled from 'styled-components';
import { DesktopVideoPlayControlType } from '../../../../main/utils/nodeServer/types/desktopWallpaper/desktopVideoPlayControl';
import { EffectBackground } from '../EffectBackground';

export type ThreeAuto = {
  context: {
    currentTime: number;
  };
  pause: () => void;
  stop: () => void;
  setBuffer: (AudioBuffer?: Buffer | null) => void;
  setLoop: (loop: boolean) => void;
  setVolume: (volume: number) => void;
  play: (currentTime?: number) => void;
  isPlaying: boolean;
  disconnect: () => void;
  source: {
    onended: ((this: AudioScheduledSourceNode, ev: Event) => any) | null;
  };
};

let renderer: any,
  scene: any,
  camera: any,
  controls: any,
  stats: any,
  composer: any,
  animationId: number | undefined;
const gui = {
  R: 20,
  G: 90,
  B: 225,
  TrianglesBgColor: 0x03a9f4,
  TrianglesLineColor: 0x03a9f4,
  lineColor: 0x00ffff,
  rotate: false,
};
let audio: ThreeAuto | undefined, analyser: any; // 音频
let linesGroup: any,
  outLine: any,
  inLine: any,
  barLine: any = [],
  barNodes: any; // 线
let barGroup: any; // 柱子
let Triangles: any = [],
  TriangleGroup: any;

// 桌面音
let source, analyserWin: AnalyserNode, voiceHighWin: Uint8Array;

type AudioPlayerProps = {
  imgSrc: string;
  audioSrc?: string;
  updateAudio?: (audio?: ThreeAuto) => void;
  onEnd?: () => void;
  energyMode?: boolean;
  isVw?: boolean;
  control: DesktopVideoPlayControlType;
  wallpaperId: string;
  onlyMusic?: boolean;
};

export const AudioPlayer = ({
  imgSrc,
  audioSrc,
  updateAudio,
  onEnd,
  energyMode,
  isVw,
  control,
  wallpaperId,
  onlyMusic,
}: AudioPlayerProps) => {
  const [positionZ] = useState(80);
  const [N] = useState(256); // 柱子数量
  const [clock] = useState(new THREE.Clock());
  const [scale, setScale] = useState(1.5); // 缩放

  const WrapperRef = useRef<HTMLDivElement>(null);

  const initControls = useCallback(() => {
    controls = new OrbitControls(camera, renderer.domElement);
    // 如果使用animate方法时，将此函数删除
    //controls.addEventListener( 'change', render );
    // 使动画循环使用时阻尼或自转 意思是否有惯性
    controls.enableDamping = true;
    //动态阻尼系数 就是鼠标拖拽旋转灵敏度
    //controls.dampingFactor = 0.25;
    //是否可以缩放
    controls.enableZoom = true;
    //是否自动旋转
    controls.autoRotate = gui.rotate;
    //设置相机距离原点的最远距离
    controls.minDistance = 1;
    //设置相机距离原点的最远距离
    controls.maxDistance = 200;
    //是否开启右键拖拽
    controls.enablePan = false;
  }, []);

  const updateCircle = useCallback(() => {
    if (barNodes) {
      linesGroup.scale.set(scale, scale, scale);
      const geometryA = outLine.geometry;
      const AttributeA = geometryA.getAttribute('position');
      const geometryB = inLine.geometry;
      const AttributeB = geometryB.getAttribute('position');

      const positions = barNodes.map((value: any) => {
        return [value.positionA(), value.positionB()];
      });
      positions.forEach((position: any, index: number) => {
        AttributeA.set([position[0].x, position[0].y], index * 3);
        AttributeB.set([position[1].x, position[1].y], index * 3);
        const geometry = barLine[index].geometry;
        const Attribute = geometry.getAttribute('position');
        Attribute.set(
          [position[0].x, position[0].y, 0, position[1].x, position[1].y, 0],
          0,
        );
        Attribute.needsUpdate = true;
      });
      AttributeA.set(
        [AttributeA.array[0], AttributeA.array[1]],
        positions.length * 3,
      );
      AttributeB.set(
        [AttributeB.array[0], AttributeB.array[1]],
        positions.length * 3,
      );
      AttributeA.needsUpdate = true;
      AttributeB.needsUpdate = true;
    }
  }, [scale]);

  const energyModePlay = useCallback(
    (func: () => void) => {
      if (energyMode) {
        if (animationId) {
          clearTimeout(animationId);
        }
        animationId = window.setTimeout(() => func(), 50);
      } else {
        if (animationId) {
          cancelAnimationFrame(animationId);
        }
        animationId = requestAnimationFrame(() => func()); // 每帧调用更新
      }
    },
    [energyMode],
  );

  const animate = useCallback(
    (dataArray?: Uint8Array) => {
      if (stats) {
        stats.update();
      }
      controls.update();

      if (analyser || !!dataArray) {
        // 获得频率数据N个
        const arr = dataArray || analyser.getFrequencyData();

        if (barGroup) {
          barGroup.rotation.z += 0.002;
          barGroup.scale.set(scale, scale, scale);
          barGroup.children.forEach((elem: any, index: number) => {
            if (gui.R) {
              elem.children[0].material.color.r = arr[index] / (gui.R * 3);
            }
            if (gui.G) {
              elem.children[0].material.color.g = arr[index] / (gui.G * 3);
            }
            if (gui.B) {
              elem.children[0].material.color.b = arr[index] / (gui.B * 3);
            }
            if (arr[index] === 0) {
              elem.scale.set(0, 0, 0);
            } else {
              let m = arr[index] / 20;
              const targetRange = Math.max(
                arr[index] / 20 - arr[index - 1] / 20,
                0,
              );
              if (m < targetRange) {
                m = targetRange;
              }

              elem.scale.set(1, m, 1);
            }
          });
        }
        const Delta = (clock as any).getDelta();
        (barNodes as any[]).forEach((node, index, array) => {
          node.strength(arr[index % array.length] * 0.1);
          node.transition(Delta);
        });
        setScale(1 + arr[Math.ceil(arr.length * 0.05)] / 500);
        // scale = 1 + arr[Math.ceil(arr.length * 0.05)] / 500;
        updateCircle();
        Triangles.forEach((triangle: any) => triangle.transition(Delta));
      }

      // renderer.render(scene, camera);
      composer.render();
      if (!dataArray) {
        energyModePlay(animate);
      }
    },
    [clock, energyModePlay, scale, updateCircle],
  );

  const handleGetMedia = useCallback(() => {
    navigator.mediaDevices
      .getUserMedia({
        audio: {
          // eslint-disable-next-line @typescript-eslint/ban-ts-comment
          // @ts-ignore
          mandatory: { chromeMediaSource: 'desktop' },
        },
        video: {
          // eslint-disable-next-line @typescript-eslint/ban-ts-comment
          // @ts-ignore
          mandatory: { chromeMediaSource: 'desktop' },
        },
      })
      .then((stream) => {
        const audioContext = new AudioContext();
        source = audioContext.createMediaStreamSource(stream);
        analyserWin = audioContext.createAnalyser();
        analyserWin.fftSize = 2048;
        source.connect(analyserWin);
        voiceHighWin = new Uint8Array(analyserWin.frequencyBinCount);

        // analyserWin = audioContext.createAnalyser();
        // analyserWin.fftSize = 2048;
        // source.connect(analyserWin);
        // voiceHighWin = new Uint8Array(analyserWin.frequencyBinCount);

        function update() {
          analyserWin.getByteFrequencyData(
            voiceHighWin as unknown as Uint8Array<ArrayBuffer>,
          ); // 获取频率数据
          animate(voiceHighWin);
          energyModePlay(update);
        }

        update(); // 启动分析
      });
  }, [animate, energyModePlay]);
  // 辉光
  const initBloomPass = useCallback(() => {
    // 辉光
    const params = {
      exposure: 0.5,
      bloomStrength: 1,
      bloomThreshold: 0,
      bloomRadius: 0.8,
    };
    const renderScene = new RenderPass(scene, camera);
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      1.5,
      0.2,
      0,
    );
    bloomPass.threshold = params.bloomThreshold;
    bloomPass.strength = params.bloomStrength;
    bloomPass.radius = params.bloomRadius;

    composer = new EffectComposer(renderer);
    // console.log(composer)
    const copyShader: any = new ShaderPass(CopyShader);
    copyShader.renderToScreen = true;
    composer.addPass(renderScene);
    composer.addPass(bloomPass);
    composer.addPass(copyShader);

    // 辉光 end
  }, []);

  const initLight = useCallback(() => {
    scene.add(new THREE.AmbientLight(0x444444));
    const light: any = new THREE.PointLight(0xffffff);
    light.position.set(80, 100, 50);
    //告诉平行光需要开启阴影投射
    light.castShadow = true;
    scene.add(light);
  }, []);

  const audioLoad = useCallback(
    (url?: string) => {
      if (url) {
        // 加载音频 start
        const listener = new THREE.AudioListener(); // 监听者
        audio = new THREE.Audio(listener) as unknown as ThreeAuto; // 非位置音频对象

        const audioLoader = new (THREE.AudioLoader as any)(); // 音频加载器
        audioLoader.load(url, function (AudioBuffer: Buffer) {
          if (audio?.isPlaying) {
            audio.stop();
            audio.setBuffer();
          }
          const controlVolume =
            control?.wallpaperVolumes?.[wallpaperId] ?? control.playVolume;

          audio?.setBuffer(AudioBuffer); // 音频缓冲区对象关联到音频对象audio
          audio?.setLoop(true); //是否循环
          audio?.setVolume(controlVolume / 100); //音量
          audio?.play(); //播放
          if (!onlyMusic) {
            // 音频分析器和音频绑定，可以实时采集音频时域数据进行快速傅里叶变换
            analyser = new THREE.AudioAnalyser(audio, N * 2);
          }
          // 监听播放结束事件
          if (onEnd && audio?.source) {
            (audio?.source as AudioBufferSourceNode).onended = () => {
              // 在此处执行音频结束后的逻辑
              onEnd?.();
            };
          }
        });
        updateAudio?.(audio);
        if (!onlyMusic) {
          animate();
        }
      } else {
        updateAudio?.(undefined);
        handleGetMedia();
        if (onEnd) {
          setTimeout(() => {
            onEnd?.();
          }, 300000);
        }
      }
    },
    [
      N,
      animate,
      control.playVolume,
      control?.wallpaperVolumes,
      handleGetMedia,
      onEnd,
      onlyMusic,
      updateAudio,
      wallpaperId,
    ],
  );

  const makeTriangle = useCallback(
    (material: any, lineMaterial: any, t: any) => {
      const triangle = new Triangle(
        2,
        new THREE.Vector3(0, 0, 0),
        Math.random() * 360,
        randomRange(5, 1),
        randomRange(0.1, 0.05),
        material,
        lineMaterial,
        {
          startShow: 15,
          endShow: 30,
          startHide: 60,
          endHide: 70,
        },
        t,
      );
      return triangle;
    },
    [],
  );

  const addTriangle = useCallback(() => {
    const material = new THREE.MeshBasicMaterial({
      color: gui.TrianglesBgColor,
    });
    const lineMaterial = new THREE.LineBasicMaterial({
      color: gui.TrianglesLineColor,
    });
    // const point = this.Triangles.length;
    const triangle = makeTriangle(material, lineMaterial, (t: any) => {
      Triangles = Triangles.filter((triangle: any) => {
        return triangle !== t;
      });
      TriangleGroup.remove(t.group);
    });
    TriangleGroup.add(triangle.group);

    Triangles.push(triangle);
  }, [makeTriangle]);

  // info 音频柱子
  const audioBars = useCallback((radius: any, countData: any) => {
    barGroup = new THREE.Group();
    const R = radius;
    const N = countData;
    for (let i = 0; i < N; i++) {
      const minGroup: any = new THREE.Group();
      const box = new THREE.BoxGeometry(1, 1, 1);
      const material = new THREE.MeshPhongMaterial({
        color: 0x00ffff,
      }); // 材质对象
      const m = i;
      const mesh: any = new THREE.Mesh(box, material);

      mesh.position.y = 0.5;
      minGroup.add(mesh);
      minGroup.position.set(
        Math.sin(((m * Math.PI) / N) * 2) * R,
        Math.cos(((m * Math.PI) / N) * 2) * R,
        0,
      );
      minGroup.rotation.z = ((-m * Math.PI) / N) * 2;
      barGroup.add(minGroup);
    }
    scene.add(barGroup);
  }, []);

  const renderGeometries = useCallback((vertices: any) => {
    const res: any = [];
    vertices = vertices.concat(vertices[0]);
    vertices.forEach((value: any) => {
      res.push(value.x, value.y, 0);
    });
    return new THREE.BufferAttribute(new Float32Array(res), 3);
  }, []);
  // info 音频线
  const audioLines = useCallback(
    (radius: any, countData: any) => {
      barNodes = range(0, countData).map((index) => {
        return new node(
          radius,
          ((index / countData) * 360 + 45) % 360,
          new THREE.Vector2(0, 0),
        );
      });
      const lineMaterial = new THREE.LineBasicMaterial({
        color: gui.lineColor,
      });
      barLine = range(0, countData).map((index) => {
        return new THREE.Line(
          (new THREE.BufferGeometry() as any).setAttribute(
            'position',
            renderGeometries([
              barNodes[index].positionA(),
              barNodes[index].positionB(),
            ]),
          ),
          lineMaterial,
        );
      });
      outLine = new THREE.Line(
        (new THREE.BufferGeometry() as any).setAttribute(
          'position',
          renderGeometries(barNodes.map((node: any) => node.positionA())),
        ),
        lineMaterial,
      );

      inLine = new THREE.Line(
        (new THREE.BufferGeometry() as any).setAttribute(
          'position',
          renderGeometries(barNodes.map((node: any) => node.positionB())),
        ),
        lineMaterial,
      );

      linesGroup = new THREE.Group();
      linesGroup.add(outLine);
      linesGroup.add(inLine);
      barLine.forEach((line: any) => linesGroup.add(line));
      scene.add(linesGroup);
    },
    [renderGeometries],
  );

  const onWindowResize = useCallback(() => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
  }, []);

  const handleDestory = useCallback(() => {
    if (audio) {
      audio?.stop(); // 停止音频播放
      audio?.disconnect(); // 断开与 AudioContext 的连接
      audio?.setBuffer(null); // 清除音频缓冲区
      audio = undefined;
    }

    if (analyser) {
      analyser.analyser.disconnect();
      analyser = undefined;
    }

    if (animationId) {
      cancelAnimationFrame(animationId);
      animationId = undefined;
    }
  }, []);

  const handleInit = useCallback(() => {
    handleDestory();

    const dom = WrapperRef.current as HTMLElement;
    dom.innerHTML = '';

    if (audio?.isPlaying) {
      audio.stop();
      audio.setBuffer();
    }

    if (onlyMusic) {
      audioLoad(audioSrc);
      return;
    }

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setClearAlpha(0);
    renderer.setSize(dom.clientWidth, dom.clientHeight);
    dom.appendChild(renderer.domElement);
    scene = new THREE.Scene();
    // scene.background = new THREE.TextureLoader().load(
    //   require('C:\\Users\\1\\Downloads\\22.png')
    // );

    camera = new THREE.PerspectiveCamera(
      75,
      window.innerWidth / window.innerHeight,
      1,
      10000,
    );
    camera.position.z = positionZ;
    window.addEventListener('resize', onWindowResize, false);

    audioLines(20, N);
    audioBars(25, N / 2); // 添加音频柱子

    TriangleGroup = new THREE.Group();

    setInterval(addTriangle.bind(this), 500);
    scene.add(TriangleGroup);

    // 加载音频 end

    initLight();
    initControls();

    // initGui();
    initBloomPass();

    // initStats();
    audioLoad(audioSrc);
  }, [
    N,
    addTriangle,
    audioBars,
    audioLines,
    audioLoad,
    audioSrc,
    handleDestory,
    initBloomPass,
    initControls,
    initLight,
    onWindowResize,
    onlyMusic,
    positionZ,
  ]);

  useEffect(() => {
    handleInit();

    return () => {
      handleDestory();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [imgLoaded, setImgLoaded] = useState<boolean>(false);
  const handleImgLoaded = useCallback(() => setImgLoaded(true), []);
  const bgOpacity = useMemo(() => (imgLoaded ? 0 : 0.3), [imgLoaded]);
  return (
    <Wrapper isVw={!!isVw} $imgLoaded={imgLoaded}>
      <div className="audio-div" ref={WrapperRef}></div>
      <EffectBackground opacity={bgOpacity} />
      <Image
        className="audio-image"
        src={imgSrc}
        preview={false}
        width="100%"
        height="100%"
        style={{ objectFit: 'cover' }}
        onLoad={handleImgLoaded}
        fallback="data:image/png;base64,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"
        placeholder={undefined}
      />
    </Wrapper>
  );
};

const Wrapper = styled.div<{ isVw: boolean; $imgLoaded: boolean }>`
  width: ${({ isVw }) => (isVw ? '100vw' : '100%')};
  height: ${({ isVw }) => (isVw ? '100vh' : '100%')};
  position: relative;
  .audio-div {
    width: 100%;
    height: 100%;
  }
  .file-select-btn {
    position: fixed;
    bottom: 0;
    left: 0;
    width: 70px;
    height: 26px;

    box-shadow: 0 0 10px #c500e5 inset;
    line-height: 26px;
    color: #c500e5;
    font-size: 12px;
    text-align: center;
    cursor: pointer;
  }

  .file-select-btn .file-input {
    display: none;
  }

  canvas {
    position: absolute;
    left: 0;
    top: 0;
    z-index: 5;
  }

  .audio-image {
    position: absolute;
    top: 0px;
    left: 0px;
    right: 0px;
    bottom: 0px;
    z-index: 3;
    width: 100%;
    height: 100%;
    opacity: ${(p) => (p.$imgLoaded ? 1 : 0)};
    transition: opacity 0.5s ease;
  }
`;
