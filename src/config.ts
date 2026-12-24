import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Loads the project's .env; variables already set in the environment win. */
export function loadEnvFile(): void {
  const file = fileURLToPath(new URL('../.env', import.meta.url));
  if (existsSync(file)) process.loadEnvFile(file);
}

export type Env = Record<string, string | undefined>;

/** Reads settings that must be present; the error names every missing one at once. */
export function required<K extends string>(env: Env, names: readonly K[]): Record<K, string> {
  const missing = names.filter((n) => !env[n]?.trim());
  if (missing.length) throw new Error(`Missing settings in .env: ${missing.join(', ')}`);
  return Object.fromEntries(names.map((n) => [n, env[n]!.trim()])) as Record<K, string>;
}

export interface Config {
  port: number;
  host: string;
  apiKey: string;
  cacheMs: number;
}

export function loadConfig(env: Env): Config {
  const { API_KEY } = required(env, ['API_KEY']);
  if (API_KEY.length < 16) throw new Error('API_KEY must have at least 16 characters.');
  const port = Number(env.PORT || 8095);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT must be a port number.');
  const hours = Number(env.CACHE_HOURS || 12);
  if (!Number.isFinite(hours) || hours < 0) throw new Error('CACHE_HOURS must be 0 or more.');
  return { port, host: env.HOST || '127.0.0.1', apiKey: API_KEY, cacheMs: hours * 3_600_000 };
}
