import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueJsx from '@vitejs/plugin-vue-jsx'
import vueDevTools from 'vite-plugin-vue-devtools'

// https://vite.dev/config/
export default defineConfig({
  // GitHub Pages отдаёт сайт из подпапки /ad-editor/ (имя репозитория) —
  // все ассеты в dist должны ссылаться на /ad-editor/assets/…
  // ВНИМАНИЕ: dev-сервер и preview тоже работают по пути /ad-editor/
  // (yarn dev печатает полный URL: http://localhost:5173/ad-editor/).
  base: '/ad-editor/',
  plugins: [
    vue(),
    vueJsx(),
    vueDevTools(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
