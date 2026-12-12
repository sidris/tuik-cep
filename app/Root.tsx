import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import App from './App';

// Güvenli alan bilgisi (gezinme çubuğu yüksekliği) tüm uygulamaya buradan verilir
export default function Root() {
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <App />
    </SafeAreaProvider>
  );
}
