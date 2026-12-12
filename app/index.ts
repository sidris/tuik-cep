import { Platform } from 'react-native';
import { registerRootComponent } from 'expo';

import Root from './Root';

// Ana ekran widget'ı (Android): arka planda güncelleme görevi
if (Platform.OS === 'android') {
  const { registerWidgetTaskHandler } = require('react-native-android-widget');
  const { widgetTaskHandler } = require('./src/widget');
  registerWidgetTaskHandler(widgetTaskHandler);
}

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
registerRootComponent(Root);
