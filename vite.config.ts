import path from 'path';
import fs from 'fs';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    const isDesktop = mode === 'desktop' || !!process.env.KBIT_DESKTOP;
    return {
      // 桌面客户端从 file:// 加载，必须用相对路径；网页版仍走子目录
      base: isDesktop ? './' : '/aitools/architect/',
      publicDir: '../../public',
      server: {
        port: 3000,
        host: '0.0.0.0',
        strictPort: false,
        origin: 'http://localhost:3000',
        proxy: {
          // 内容登记 beacon（watermarkService 以同域裸路径 /api/content 调用）
          '/api/content': {
            target: 'http://localhost:3002',
            changeOrigin: true,
            timeout: 30000
          },
          // ===== 子应用 /aitools/architect 下的接口（dev base 与 vite base 一致）=====
          '/aitools/architect/api/auth': {
            target: 'https://api.kbitai.com.cn',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            // api.kbitai.com.cn 已部署专属 LiteSSL 证书（2026-09-11 验证通过），保持严格证书校验
            secure: true,
            timeout: 30000
          },
          '/aitools/architect/api/user': {
            target: 'https://api.kbitai.com.cn',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            secure: true,
            timeout: 30000
          },
          '/aitools/architect/api/usage': {
            target: 'https://api.kbitai.com.cn',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            secure: true,
            timeout: 30000
          },
          '/aitools/architect/api/analyze': {
            target: 'https://api.kbitai.com.cn',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            secure: true,
            timeout: 30000
          },
          '/aitools/architect/api/search': {
            target: 'https://api.kbitai.com.cn',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            secure: true,
            timeout: 30000
          },
          // P1-B 资产上传属自家后端，必须排在通用 /api/ph8 之前
          '/aitools/architect/api/upload': {
            target: 'https://api.kbitai.com.cn',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            secure: true,
            timeout: 60000
          },
          // Studio 数字工作室：本地联调指向本地后端 3001
          '/aitools/architect/api/providers': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 30000
          },
          '/aitools/architect/api/keys': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 30000
          },
          '/aitools/architect/api/jobs': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 600000,
            proxyTimeout: 600000
          },
          '/aitools/architect/api/studio': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 60000
          },
          '/aitools/architect/api/projects': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 600000,
            proxyTimeout: 600000
          },
          '/aitools/architect/api/design-briefs': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 60000
          },
          '/aitools/architect/api/directions': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 60000
          },
          '/aitools/architect/api/consents': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 60000
          },
          '/aitools/architect/api/source-grants': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 60000
          },
          '/aitools/architect/api/employees': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 60000
          },
          '/aitools/architect/api/quality': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 60000
          },
          '/aitools/architect/api/review-queue': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 60000
          },
          '/aitools/architect/api/rbac': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 60000
          },
          '/aitools/architect/api/asset-tags': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 60000
          },
          '/aitools/architect/api/artifacts': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 60000
          },
          '/aitools/architect/api/reports': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 60000
          },
          '/aitools/architect/api/tasks': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 60000
          },
          '/aitools/architect/api/task-runs': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 60000
          },
          '/aitools/architect/api/knowledge': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 600000,
            proxyTimeout: 600000
          },
          '/aitools/architect/api/agents': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 60000
          },
          '/aitools/architect/api/briefs': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 600000,
            proxyTimeout: 600000
          },
          '/aitools/architect/api/deliverables': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 600000,
            proxyTimeout: 600000
          },
          '/aitools/architect/api/media': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 600000,
            proxyTimeout: 600000
          },
          '/aitools/architect/api/studio-api': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 600000,
            proxyTimeout: 600000
          },
          // PH8 用户信息（用户等级）走生产后端（必须排在通用 /api/ph8 之前，避免被 wellai 通配捕获）
          '/aitools/architect/api/ph8/user-info': {
            target: 'https://api.kbitai.com.cn',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            secure: true,
            timeout: 30000
          },
          // PH8 用量类接口属自家后端（ph8UsageService 多候选），必须排在 wellai 通配之前
          '^/aitools/architect/api/ph8(-openai)?/(usage|dashboard|users)': {
            target: 'https://api.kbitai.com.cn',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            secure: true,
            timeout: 30000
          },
          // P1-A/P1-B 工作台接口：本地联调临时指向本地后端 3001（生产未部署这些路由）
          '/aitools/architect/api/ph8/video-tasks': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 30000
          },
          '/aitools/architect/api/ph8/video-projects': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 120000
          },
          '/aitools/architect/api/ph8/video-assets': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect/, ''),
            timeout: 30000
          },
          '/aitools/architect/api/ph8': {
            target: 'https://wellai.cc',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect\/api\/ph8/, '/v1'),
            headers: {
              'Authorization': `Bearer ${env.PH8_GATEWAY_KEY}`
            },
            secure: true,
            timeout: 300000,
            proxyTimeout: 300000
          },
          '/aitools/architect/api/ph8-openai': {
            target: 'https://wellai.cc',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/aitools\/architect\/api\/ph8-openai/, '/openai/v1'),
            headers: {
              'Authorization': `Bearer ${env.PH8_GATEWAY_KEY}`
            },
            secure: true,
            timeout: 300000,
            proxyTimeout: 300000
          }
        }
      },
      plugins: [
        react(),
        tailwindcss(),
        // 桌面模式从 file:// 加载，/public/xxx 这类绝对路径会指向盘符根目录而 404，构建时改成相对路径
        ...(isDesktop
          ? [{
              name: 'kbit-relative-public',
              apply: 'build' as const,
              generateBundle(_options: unknown, bundle: Record<string, { type: string; code?: string; source?: string | Uint8Array }>) {
                // 兼容 payment_${ie}_qrcode.png 这类模板字符串拼接
                const fix = (text: string) => text.replace(/\/public\/(?=[A-Za-z0-9_$\-{}.]+\.[A-Za-z0-9]{2,5})/g, './');
                for (const file of Object.values(bundle)) {
                  if (file.type === 'chunk' && typeof file.code === 'string') file.code = fix(file.code);
                  else if (file.type === 'asset' && typeof file.source === 'string') file.source = fix(file.source);
                }
              }
            }]
          : []),
        {
          name: 'serve-public-dir',
          configureServer(server) {
            server.middlewares.use('/public', (req, res, next) => {
              const filePath = path.resolve(__dirname, '../../public', req.url!.slice(1));
              if (fs.existsSync(filePath)) {
                res.end(fs.readFileSync(filePath));
              } else {
                next();
              }
            });
          }
        }
      ],
      define: {
        // API Key 不再注入前端，改由后端管理
        'process.env.API_KEY': JSON.stringify(''),
        'process.env.GEMINI_API_KEY': JSON.stringify('')
      },
      optimizeDeps: {
        exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/core', '@ffmpeg/util'],
        // tldraw 与其子包一起预构建，共享同一份 chunk；
        // 否则 tldraw 内部内联一份 @tldraw/store，StudioCardShape 直连 @tldraw/editor 又出一份，控制台会报"多实例"
        include: [
          'tldraw',
          '@tldraw/editor',
          '@tldraw/state',
          '@tldraw/state-react',
          '@tldraw/store',
          '@tldraw/tlschema',
          '@tldraw/utils',
          '@tldraw/validate'
        ]
      },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        },
        dedupe: [
          'react',
          'react-dom',
          'react/jsx-runtime',
          'react/jsx-dev-runtime',
          'use-sync-external-store',
          'tldraw',
          '@tldraw/editor',
          '@tldraw/state',
          '@tldraw/state-react',
          '@tldraw/store',
          '@tldraw/tlschema',
          '@tldraw/utils',
          '@tldraw/validate'
        ]
      },
      build: {
        outDir: 'dist',
        assetsDir: 'assets',
        sourcemap: true,
        minify: 'terser',
        terserOptions: {
          compress: {
            drop_console: mode === 'production',
            drop_debugger: mode === 'production'
          }
        }
      }
    };
});
