import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const pages = process.env.STILLBROOK_WEB_BUILD === 'pages';
const base = pages ? process.env.STILLBROOK_PWA_BASE ?? '/' : '/';
if (base !== '/' && !/^\/[A-Za-z0-9_][A-Za-z0-9_.-]*\/$/.test(base)) throw Error('Invalid GitHub Pages base path');

const mediaHosts = 'https://www.audiotreasure.com https://media.fhl.net https://publicdomainaudiobibles.com https://account-media.s3.amazonaws.com';
const pagesPolicy = ["default-src 'self'", "connect-src 'self' " + mediaHosts, "media-src 'self' blob: " + mediaHosts,
  "img-src 'self' data: blob:", "style-src 'self' 'unsafe-inline'", "object-src 'none'", "base-uri 'none'", "form-action 'none'"].join('; ');

export default defineConfig({
  base,
  plugins: [
    svelte(),
    ...(pages ? [{ name: 'stillbrook-pages-policy', apply: 'build' as const,
      transformIndexHtml: { order: 'pre' as const, handler: (html: string) => html.replace('<head>',
        '<head>\n    <meta http-equiv="Content-Security-Policy" content="' + pagesPolicy + '">') },
    }] : []),
    VitePWA({
      injectRegister: false,
      registerType: 'prompt',
      includeManifestIcons: false,

      manifest: {
        id: base,
        name: 'Stillbrook',
        short_name: 'Stillbrook',
        description: 'A quiet place to engage with Scripture.',
        start_url: base,
        scope: base,
        display: 'standalone',
        theme_color: '#f7f6ef',
        background_color: '#f7f6ef',
        lang: 'en',
        icons: [
          { src: 'icons/stillbrook-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/stillbrook-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/stillbrook-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,wasm,png,svg,wav,pdf,pack,gif,mid,json,md,txt,webp,ttf}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: 'index.html',
        manifestTransforms: [async (entries) => ({
          manifest: entries.sort((a, b) => a.url < b.url ? -1 : Number(a.url > b.url)),
        })],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
      },
    }),
  ],
  server: { strictPort: true },
});
