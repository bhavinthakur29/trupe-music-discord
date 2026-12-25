import 'dotenv/config';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const env = (name, fallback = '') => process.env[name]?.trim() || fallback;
const int = (name, fallback) => Number.parseInt(env(name), 10) || fallback;

function node(id, prefix, defaults = {}) {
  const host = env(`${prefix}_HOST`, defaults.host);
  if (!host) return null;
  return {
    id,
    host,
    port: int(`${prefix}_PORT`, defaults.port ?? 2333),
    authorization: env(`${prefix}_PASSWORD`, defaults.password),
    secure: env(`${prefix}_SECURE`) ? env(`${prefix}_SECURE`) === 'true' : Boolean(defaults.secure),
    retryDelay: int('LAVALINK_RETRY_DELAY_MS', 5000),
    retryAmount: int('LAVALINK_RETRY_AMOUNT', 1000),
  };
}

const local = env('LAVALINK_MODE', env('NODE_ENV') === 'development' ? 'local' : 'server').toLowerCase() === 'local';
const primary = local
  ? node('main', 'LAVALINK_LOCAL', { host: 'localhost', password: env('LAVALINK_LOCAL_AUTHORIZATION', 'youshallnotpass') })
  : node('main', 'LAVALINK', { port: 443, secure: true });

export const config = {
  token: env('DISCORD_TOKEN'),
  clientId: env('CLIENT_ID'),
  ownerId: env('BOT_OWNER_ID', '527489750815342625'),
  ownerGuildId: env('OWNER_GUILD_ID'),
  registerOnStart: env('REGISTER_ON_START', 'true') !== 'false',
  emptyLeaveMs: int('EMPTY_LEAVE_MS', 180_000),
  idleMs: int('LAVALINK_IDLE_DESTROY_MS', 60_000),
  dbPath: env('DB_PATH', join(ROOT, 'data', 'trupe.db')),
  legacySettingsPath: join(ROOT, 'data', 'guildSettings.json'),
  spotify: {
    clientId: env('SPOTIFY_CLIENT_ID'),
    clientSecret: env('SPOTIFY_CLIENT_SECRET'),
    redirectUri: env('SPOTIFY_REDIRECT_URI', 'http://127.0.0.1:8888/callback'),
  },
  nodes: [primary, node('fallback', 'LAVALINK_FALLBACK')].filter(Boolean),
};

export function assertConfig() {
  const missing = [];
  if (config.token.length < 50) missing.push('DISCORD_TOKEN');
  if (!config.clientId) missing.push('CLIENT_ID');
  if (!primary) missing.push('LAVALINK_HOST');
  if (missing.length) throw new Error(`Missing or invalid in .env: ${missing.join(', ')}`);
}
