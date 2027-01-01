import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';

function buildId() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'local';
  }
}

export default defineConfig({
  // Relative paths, so the game works under https://<user>.github.io/<repository>/.
  base: './',
  define: { __BUILD_ID__: JSON.stringify(buildId()) },
  build: { target: 'safari16.4', chunkSizeWarningLimit: 900 },
});
