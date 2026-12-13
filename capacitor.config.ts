import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.geosocia.app',
  appName: 'Geosocia',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
}

export default config
