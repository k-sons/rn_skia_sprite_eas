# Skia Web Setup Notes

## 상황

Android 실제 기기에서는 Skia 스프라이트 애니메이션이 정상 동작했지만, 웹 실행 시 화면이 비어 있고 브라우저 콘솔에 아래 에러가 발생했다.

```text
Cannot read properties of undefined (reading 'XYWHRect')
```

## 원인

React Native Skia는 웹에서 CanvasKit WebAssembly를 먼저 로드해야 한다.

처음 작성한 `index.web.js`는 아래 구조였다.

```js
import { LoadSkiaWeb } from '@shopify/react-native-skia/lib/module/web';
import { registerRootComponent } from 'expo';
import App from './App';

LoadSkiaWeb({ locateFile: () => '/canvaskit.wasm' }).then(() => {
  registerRootComponent(App);
});
```

겉보기에는 `LoadSkiaWeb()` 이후에 앱이 실행되는 것처럼 보이지만, 실제로는 `import App from './App'`가 먼저 실행된다.

그 결과 `App.js` 안의 Skia 코드가 CanvasKit 초기화 전에 평가되었다.

문제가 된 대표 코드:

```js
const transforms = [Skia.RSXform(1, 0, 0, 0)];
```

또는:

```js
rect(frame * FRAME_W, 0, FRAME_W, FRAME_H)
```

이 코드들은 내부적으로 웹 Skia 객체를 사용한다. 하지만 CanvasKit이 아직 준비되지 않았기 때문에 `Skia.XYWHRect`가 `undefined` 상태였고, 에러가 발생했다.

## 해결

`App`을 정적 import 하지 않고, `LoadSkiaWeb()` 완료 후 동적 import 하도록 변경했다.

```js
import { LoadSkiaWeb } from '@shopify/react-native-skia/lib/module/web';
import { registerRootComponent } from 'expo';

LoadSkiaWeb({ locateFile: () => '/canvaskit.wasm' }).then(async () => {
  const { default: App } = await import('./App');
  registerRootComponent(App);
});
```

이렇게 하면 CanvasKit 로드가 끝난 뒤에 `App.js`가 평가되므로, `Skia.RSXform()`과 `rect()`가 정상 동작한다.

## 추가로 적용한 웹 호환 변경

처음 애니메이션은 `useRectBuffer`와 `react-native-reanimated`의 `useSharedValue`를 사용했다.

```js
const sprites = useRectBuffer(1, (r) => {
  'worklet';
  r.setXYWH(frameIndex.value * FRAME_W, 0, FRAME_W, FRAME_H);
});
```

이 방식은 네이티브에서는 효율적이지만, 웹 초기 설정 단계에서는 Skia 초기화 순서와 워크렛 처리 때문에 에러 추적이 어려웠다.

그래서 웹 확인용으로 `useState`와 `useMemo` 기반 코드로 변경했다.

```js
const [frame, setFrame] = useState(0);

const sprites = useMemo(
  () => [rect(frame * FRAME_W, 0, FRAME_W, FRAME_H)],
  [frame]
);
```

## 실제 기기 영향

`index.web.js`는 웹 전용 진입 파일이다.

Android 실제 기기에서는 기존 `index.js`가 사용된다.

따라서 `index.web.js` 수정은 Android 실제 기기 실행에 영향을 주지 않는다.

다만 `App.js`의 애니메이션 방식은 `useRectBuffer`에서 `useState` 기반으로 바뀌었기 때문에 Android에서도 같은 React state 방식으로 동작한다.

현재처럼 2프레임, 4FPS 테스트에는 문제가 없다.

하지만 나중에 프레임 수가 많아지거나 30/60FPS 애니메이션을 만들 경우, `useState` 방식은 JS 리렌더가 자주 발생해서 성능에 불리할 수 있다.

그때는 Android 실제 기기용으로 `useRectBuffer` + Reanimated 방식으로 다시 최적화하는 것이 좋다.

## 현재 결론

- 웹에서 빈 화면이 나온 원인은 CanvasKit 로드 전에 `App.js`가 import된 것이다.
- `index.web.js`에서 동적 import로 해결했다.
- Android 실제 기기 진입점은 `index.js`이므로 웹 진입점 변경은 실제 기기에 직접 영향이 없다.
- 현재 `App.js`의 `useState` 애니메이션은 웹과 Android 모두 동작하지만, 고성능 스프라이트 애니메이션에는 최종 방식이 아니다.

## 웹과 실제 기기가 둘 다 동작하는 이유

현재 프로젝트는 플랫폼별로 다른 진입 파일을 사용한다.

Android 실제 기기에서는 `index.js`가 사용된다.

```js
import { registerRootComponent } from 'expo';

import App from './App';

registerRootComponent(App);
```

웹에서는 `index.web.js`가 사용된다.

```js
import { LoadSkiaWeb } from '@shopify/react-native-skia/lib/module/web';
import { registerRootComponent } from 'expo';

LoadSkiaWeb({ locateFile: () => '/canvaskit.wasm' }).then(async () => {
  const { default: App } = await import('./App');
  registerRootComponent(App);
});
```

즉, Android는 바로 `App`을 실행하고, 웹은 CanvasKit을 먼저 로드한 뒤 `App`을 실행한다.

그래서 같은 `App.js`를 사용하더라도 진입 순서가 다르다.

- Android: 네이티브 Skia 모듈이 dev build 안에 이미 포함되어 있음
- Web: CanvasKit WASM을 브라우저에서 먼저 로드해야 함

이 차이 때문에 웹에만 `index.web.js` 처리가 필요했다.

## 웹 문제 해결 과정

### 1. 처음 문제 코드

처음 웹 진입 코드는 아래처럼 작성되어 있었다.

```js
import { LoadSkiaWeb } from '@shopify/react-native-skia/lib/module/web';
import { registerRootComponent } from 'expo';
import App from './App';

LoadSkiaWeb({ locateFile: () => '/canvaskit.wasm' }).then(() => {
  registerRootComponent(App);
});
```

문제는 `import App from './App'`가 `LoadSkiaWeb()`보다 먼저 실행된다는 점이다.

이때 `App.js` 안의 아래 코드가 먼저 평가된다.

```js
const transforms = [Skia.RSXform(1, 0, 0, 0)];
```

또는:

```js
const sprites = useMemo(
  () => [rect(frame * FRAME_W, 0, FRAME_W, FRAME_H)],
  [frame]
);
```

웹 Skia 객체가 준비되기 전에 `Skia.RSXform()`이나 `rect()`가 실행되면 내부의 `XYWHRect`를 찾지 못해서 에러가 발생한다.

```text
Cannot read properties of undefined (reading 'XYWHRect')
```

### 2. 해결 코드

`App`을 처음부터 import하지 않고, CanvasKit 로드가 끝난 뒤 동적으로 import하도록 바꿨다.

```js
import { LoadSkiaWeb } from '@shopify/react-native-skia/lib/module/web';
import { registerRootComponent } from 'expo';

LoadSkiaWeb({ locateFile: () => '/canvaskit.wasm' }).then(async () => {
  const { default: App } = await import('./App');
  registerRootComponent(App);
});
```

이제 실행 순서는 아래처럼 바뀐다.

```text
1. index.web.js 실행
2. CanvasKit WASM 로드
3. 로드 완료 후 App.js import
4. Skia.RSXform(), rect() 실행
5. Canvas/Atlas 렌더링
```

이 순서가 되어야 웹에서 Skia가 정상 동작한다.

## 애니메이션 방식 변경 이유

### 1. 네이티브에 유리한 방식

처음에는 아래처럼 `useRectBuffer`와 Reanimated의 `useSharedValue`를 사용했다.

```js
import {
  Canvas,
  Atlas,
  Skia,
  useImage,
  useRectBuffer,
} from '@shopify/react-native-skia';
import { useSharedValue } from 'react-native-reanimated';

const frameIndex = useSharedValue(0);

const sprites = useRectBuffer(1, (r) => {
  'worklet';
  r.setXYWH(frameIndex.value * FRAME_W, 0, FRAME_W, FRAME_H);
});
```

이 방식의 장점은 프레임 변경이 React 리렌더에 덜 의존한다는 점이다.

특히 Android 실제 기기에서 30FPS나 60FPS 애니메이션을 만들 때 더 유리하다.

이유:

- Reanimated shared value가 UI thread/worklet 쪽에서 움직일 수 있음
- React state 변경으로 화면 전체가 자주 리렌더되는 부담이 줄어듦
- 많은 스프라이트나 빠른 프레임 전환에 더 적합함

### 2. 웹 확인을 위해 바꾼 방식

현재는 아래처럼 `useState`와 `useMemo`를 사용한다.

```js
import { Canvas, Atlas, Skia, useImage, rect } from '@shopify/react-native-skia';
import { useEffect, useMemo, useState } from 'react';

const [frame, setFrame] = useState(0);

const sprites = useMemo(
  () => [rect(frame * FRAME_W, 0, FRAME_W, FRAME_H)],
  [frame]
);

useEffect(() => {
  const interval = setInterval(() => {
    setFrame((f) => (f + 1) % TOTAL_FRAMES);
  }, 1000 / FPS);

  return () => clearInterval(interval);
}, []);
```

이 방식의 장점은 단순하고 웹에서도 이해하기 쉽다는 점이다.

현재 테스트처럼 2프레임, 4FPS 정도에서는 충분하다.

하지만 단점도 있다.

- `setFrame()`이 실행될 때마다 React state가 바뀜
- state 변경으로 컴포넌트가 다시 렌더링됨
- FPS가 높아지면 JS thread 부담이 커질 수 있음
- 여러 캐릭터를 동시에 애니메이션하면 성능 저하 가능성이 커짐

## 성능 관점 비교

### 현재 방식: `useState` + `useMemo`

적합한 상황:

- 웹에서 빠르게 동작 확인
- 프레임 수가 적음
- FPS가 낮음
- 학습용 코드
- 단일 캐릭터 테스트

주의할 점:

현재 방식은 Android 실제 기기에서도 동작한다. 하지만 30FPS/60FPS 애니메이션으로 확장하면 React 리렌더가 많아져 성능에 부정적인 영향을 줄 수 있다.

### 최적화 방식: `useRectBuffer` + Reanimated

적합한 상황:

- Android 실제 기기 중심 개발
- 30FPS 또는 60FPS 애니메이션
- 캐릭터가 여러 개 등장
- 스프라이트 프레임 전환이 자주 발생
- 게임처럼 움직임이 많은 화면

주의할 점:

웹에서 바로 쓰려면 CanvasKit 로드 순서와 Reanimated 웹 동작까지 함께 고려해야 해서 설정과 디버깅이 더 복잡하다.

## 앞으로의 추천 방향

지금 단계에서는 웹 확인을 위해 `useState` 방식을 유지해도 된다.

현재 목표가 Skia 흐름 학습이라면 아래 순서가 좋다.

```text
1. 웹/Android 둘 다 보이는 단순 코드로 개념 익히기
2. src/dst, Atlas, 프레임 좌표 이해하기
3. 상태 전환 idle/walk 구조 만들기
4. 실제 Android 기기로 돌아가서 성능 확인하기
5. 필요하면 useRectBuffer + Reanimated로 최적화하기
```

최종적으로 Android 실제 기기에서 스프라이트 애니메이션 품질을 높일 때는 `useRectBuffer + Reanimated` 방식으로 돌아가는 것이 좋다.
