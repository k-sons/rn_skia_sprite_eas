import { LoadSkiaWeb } from '@shopify/react-native-skia/lib/module/web';
import { registerRootComponent } from 'expo';

LoadSkiaWeb({ locateFile: () => '/canvaskit.wasm' }).then(async () => {
  const { default: App } = await import('./App');
  registerRootComponent(App);
});
