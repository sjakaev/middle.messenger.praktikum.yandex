/* eslint-disable import/no-extraneous-dependencies */
import { defineConfig } from 'vite';
import viteInspect from 'vite-plugin-inspect';

export default defineConfig({
    build: {
        outDir: 'dist',
    },
    server: {
        proxy: {
            '/api': 'http://localhost:3000',
            '/ws': { target: 'ws://localhost:3000', ws: true },
        },
    },
    css: {
        preprocessorOptions: {
            scss: {
                // The boil mixin is used by component styles imported on their own.
                additionalData: '@import "./src/boilMixin";\n',
            },
        },
    },
    plugins: [
        viteInspect(),
    ],
});
