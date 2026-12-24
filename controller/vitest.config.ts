import path from 'node:path';
import solid from '@solidjs/vite-plugin';
import { defineConfig } from 'vitest/config';

const root = path.resolve(import.meta.dirname, '..');

export default defineConfig({
  test: {
    projects: [
      {
        resolve: {
          tsconfigPaths: true,
        },
        plugins: [solid({ ssr: true })],
        server: {
          fs: {
            allow: [root],
          },
        },
        test: {
          name: 'ssr',
          environment: 'node',
          include: ['src/**/*.test.{ts,tsx}'],
          exclude: ['src/**/*.client.test.{ts,tsx}'],
        },
      },
      {
        resolve: {
          tsconfigPaths: true,
          conditions: ['browser', 'development'],
        },
        ssr: {
          resolve: {
            conditions: ['browser', 'development'],
            externalConditions: ['browser', 'development'],
          },
        },
        plugins: [solid({ solid: { generate: 'dom' } })],
        server: {
          fs: {
            allow: [root],
          },
        },
        test: {
          name: 'client',
          environment: 'node',
          include: ['src/**/*.client.test.{ts,tsx}'],
          server: {
            deps: {
              inline: [/^solid-js/, /^@solidjs\/web/],
            },
          },
        },
      },
    ],
  },
});
