import { loadConfig, loadEnvFile } from './config.js';
import { startMonitor } from './monitor.js';
import { createProvider } from './providers/index.js';
import { buildServer } from './server.js';

try {
  loadEnvFile();
  const config = loadConfig(process.env);
  const provider = createProvider();
  const app = buildServer({ apiKey: config.apiKey, cacheMs: config.cacheMs, provider, logger: true });
  await app.listen({ port: config.port, host: config.host });

  const env = process.env;
  if (env.HA_WEBHOOK_URL && env.TNEB_CONSUMER_NO && env.TNEB_MOBILE) {
    startMonitor({
      provider,
      consumerNo: env.TNEB_CONSUMER_NO,
      mobile: env.TNEB_MOBILE,
      webhookUrl: env.HA_WEBHOOK_URL,
      schedule: env.MONITOR_SCHEDULE || undefined,
    });
  }
} catch (e) {
  console.error(`Could not start: ${(e as Error).message}`);
  process.exit(1);
}
