import { Canvas, Atlas, Skia, useImage, rect } from '@shopify/react-native-skia';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';

const FRAME_W = 128;
const FRAME_H = 128;
const TOTAL_FRAMES = 2;
const FPS = 4;

const transforms = [Skia.RSXform(1, 0, 0, 0)];

export default function App() {
  const sheet = useImage(require('./sheet.png'));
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

  if (!sheet) return null;

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <Canvas style={{ width: 128, height: 128 }}>
        <Atlas
          image={sheet}
          sprites={sprites}
          transforms={transforms}
        />
      </Canvas>
    </View>
  );
}

/*
  Android optimization note:

  The current code uses useState + useMemo so it can run on both web and Android.
  For heavier Android sprite animation later, switch back to the pattern below.
  It updates the sprite rectangle through Skia/Reanimated instead of React state,
  so it is better for 30/60 FPS animation or many sprites.

  Required imports:
  import { useRectBuffer } from '@shopify/react-native-skia';
  import { useSharedValue } from 'react-native-reanimated';

  Replace:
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

  With:
    const frameIndex = useSharedValue(0);

    const sprites = useRectBuffer(1, (r) => {
      'worklet';
      r.setXYWH(frameIndex.value * FRAME_W, 0, FRAME_W, FRAME_H);
    });

    useEffect(() => {
      const interval = setInterval(() => {
        frameIndex.value = (frameIndex.value + 1) % TOTAL_FRAMES;
      }, 1000 / FPS);
      return () => clearInterval(interval);
    }, []);
*/
