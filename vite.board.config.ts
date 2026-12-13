import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = dirname(fileURLToPath(import.meta.url))

/** 公告板独立构建：产物直接上传到网站 /board/，资源全部使用相对路径。 */
export default defineConfig({
  root: resolve(projectRoot, 'board'),
  base: './',
  envDir: projectRoot,
  plugins: [react()],
  publicDir: false,
  build: {
    outDir: resolve(projectRoot, 'board-dist'),
    emptyOutDir: true,
  },
  server: { host: '0.0.0.0', port: 5174 },
  preview: { host: '0.0.0.0', port: 4174 },
})
