import { cpSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  base: '/chokpdf/',
  plugins: [
    {
      name: 'pdfjs-assets',
      config() {
        mkdirSync('public/pdfjs', { recursive: true })
        for (const folder of ['cmaps', 'standard_fonts']) {
          cpSync(resolve('node_modules/pdfjs-dist', folder), resolve('public/pdfjs', folder), { recursive: true })
        }
        cpSync('node_modules/pdfjs-dist/LICENSE', 'public/pdfjs/LICENSE')
      },
    },
    react(),
    tailwindcss(),
  ],
})
