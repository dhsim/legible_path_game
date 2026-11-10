// 그래픽 장치 이름으로 소프트웨어 그리기(GPU 없이 CPU 로 그림)인지 가른다. src/scene.js 가 WEBGL_debug_renderer_info 의 이름을 넘긴다.
// 이런 환경(원격·가상 머신 브라우저, GPU 가 막힌 브라우저)에서는 장면을 새로 만들 때 셰이더 컴파일과 그림자·환경 조명 계산으로 화면이 수 초~수십 초 멈춘다.
export const isSoftwareRenderer = (name) => /swiftshader|llvmpipe|softpipe|software|basic render/i.test(String(name ?? ''));
