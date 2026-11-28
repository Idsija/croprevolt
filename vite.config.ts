import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';

const VIRTUAL_CLAY_MODELS_ID = 'virtual:clay-models';
const RESOLVED_CLAY_MODELS_ID = '\0' + VIRTUAL_CLAY_MODELS_ID;

/**
 * Auto-discovers any .glb 3D clay figurine files dropped into public/models/
 * plus optional per-model orientation/scale overrides in public/models/overrides.json.
 * Zero 404 requests for units still using PNG standees, and instant HMR reload
 * in `npm run dev` the moment a new .glb is added!
 */
function clayModelsManifestPlugin(): Plugin {
  const modelsDir = path.resolve(process.cwd(), 'public/models');

  const scanModels = () => {
    const keys: string[] = [];
    let overrides: Record<string, unknown> = {};
    if (fs.existsSync(modelsDir)) {
      for (const entry of fs.readdirSync(modelsDir)) {
        if (entry.toLowerCase().endsWith('.glb')) {
          keys.push(entry.slice(0, -4));
        }
      }
      keys.sort();
      const overridesPath = path.join(modelsDir, 'overrides.json');
      if (fs.existsSync(overridesPath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(overridesPath, 'utf8'));
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            overrides = parsed as Record<string, unknown>;
          }
        } catch {
          // Ignore malformed overrides.json during live edits
        }
      }
    }
    return { keys, overrides };
  };

  return {
    name: 'crop-revolt-clay-models-manifest',
    resolveId(id) {
      if (id === VIRTUAL_CLAY_MODELS_ID) return RESOLVED_CLAY_MODELS_ID;
      return null;
    },
    load(id) {
      if (id !== RESOLVED_CLAY_MODELS_ID) return null;
      const { keys, overrides } = scanModels();
      return [
        `export const AVAILABLE_CLAY_GLB_KEYS = ${JSON.stringify(keys)};`,
        `export const CLAY_GLB_OVERRIDES = ${JSON.stringify(overrides)};`,
      ].join('\n');
    },
    configureServer(server) {
      server.watcher.add(modelsDir);
      const handleFsChange = (file: string) => {
        const normalized = path.resolve(file);
        if (
          normalized.startsWith(modelsDir) &&
          (normalized.toLowerCase().endsWith('.glb') || normalized.endsWith('overrides.json'))
        ) {
          const mod = server.moduleGraph.getModuleById(RESOLVED_CLAY_MODELS_ID);
          if (mod) {
            server.moduleGraph.invalidateModule(mod);
          }
          server.ws.send({ type: 'full-reload' });
        }
      };
      server.watcher.on('add', handleFsChange);
      server.watcher.on('unlink', handleFsChange);
      server.watcher.on('change', handleFsChange);
    },
  };
}

export default defineConfig({
  plugins: [vue(), clayModelsManifestPlugin()],
  server: {
    host: true,
    port: 5173,
    strictPort: false,
    allowedHosts: true,
  },
  preview: {
    host: true,
    port: 4173,
    strictPort: false,
    allowedHosts: true,
  },
});
