import { loadConfig, loadEnvFile } from './config.js';
import { createProvider } from './providers/index.js';
import { buildServer } from './server.js';

try {
  loadEnvFile();
  const config = loadConfig(process.env);
  const provider = createProvider();
  const app = buildServer({ apiKey: config.apiKey, cacheMs: config.cacheMs, provider, logger: true });
  await app.listen({ port: config.port, host: config.host });
} catch (e) {
  console.error(`Could not start: ${(e as Error).message}`);
  process.exit(1);
}
