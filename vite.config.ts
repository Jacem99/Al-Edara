import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';

function createCapacitorBuildIsolationPlugin(isCapacitorBuild: boolean): Plugin {
  const virtualId = 'virtual:pwa-register';
  const resolvedVirtualId = '\0virtual:pwa-register';
  const webOnlyArtifacts = [
    'sql-wasm.wasm',
    'Al_Edara_Technical_Audit_Report.pdf',
    'pwa-192x192.png',
    'pwa-512x512.png',
    'sw.js',
    'manifest.webmanifest',
  ];

  return {
    name: 'al-edara-capacitor-build-isolation',
    resolveId(id) {
      if (isCapacitorBuild && id === virtualId) {
        return resolvedVirtualId;
      }
      return null;
    },
    load(id) {
      if (isCapacitorBuild && id === resolvedVirtualId) {
        return 'export function registerSW() { return () => Promise.resolve(); }';
      }
      return null;
    },
    closeBundle() {
      if (!isCapacitorBuild) return;
      const distDir = path.resolve(import.meta.dirname ?? '.', 'dist');
      if (!fs.existsSync(distDir)) return;
      for (const fileName of webOnlyArtifacts) {
        const fullPath = path.join(distDir, fileName);
        if (fs.existsSync(fullPath)) {
          fs.rmSync(fullPath, { force: true });
        }
      }
      for (const entry of fs.readdirSync(distDir)) {
        if (entry.startsWith('workbox-') && entry.endsWith('.js')) {
          fs.rmSync(path.join(distDir, entry), { force: true });
        }
      }
    },
  };
}

export default defineConfig(() => {
  const isCapacitorBuild = process.env.CAPACITOR_BUILD === 'true';

  return {
    define: {
      'import.meta.env.VITE_CAPACITOR_BUILD': JSON.stringify(isCapacitorBuild ? '1' : ''),
    },
    plugins: [
      react(),
      tailwindcss(),
      createCapacitorBuildIsolationPlugin(isCapacitorBuild),
      ...(!isCapacitorBuild
        ? [
            VitePWA({
              registerType: 'autoUpdate',
              injectRegister: false,
              includeAssets: [
                'icon.svg',
                'apple-touch-icon.png',
                'pwa-192x192.png',
                'pwa-512x512.png',
                'sql-wasm.wasm',
              ],
              manifest: {
                id: '/',
                name: 'Al-Edara (الإدارة) - نظام المعلم الشامل بدون إنترنت',
                short_name: 'الإدارة',
                description:
                  'نظام إدارة المعلمين الشامل والعمل بدون إنترنت 100% لإدارة المراكز والمجموعات والطلاب والحضور والدرجات والماليات',
                theme_color: '#0f766e',
                background_color: '#f8fafc',
                display: 'standalone',
                orientation: 'portrait',
                dir: 'rtl',
                lang: 'ar',
                start_url: '/',
                scope: '/',
                icons: [
                  {
                    src: '/pwa-192x192.png',
                    sizes: '192x192',
                    type: 'image/png',
                    purpose: 'any',
                  },
                  {
                    src: '/pwa-512x512.png',
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'any',
                  },
                  {
                    src: '/pwa-512x512.png',
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'maskable',
                  },
                ],
              },
              workbox: {
                globPatterns: ['**/*.{js,css,html,ico,png,svg,wasm,woff,woff2}'],
                maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
              },
              devOptions: {
                enabled: process.env.DISABLE_HMR !== 'true',
                type: 'module',
              },
            }),
          ]
        : []),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname ?? '.', '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
