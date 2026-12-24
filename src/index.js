import { Client, GatewayIntentBits, Options } from 'discord.js';
import { createApp } from './app.js';
import { assertConfig, config } from './config/index.js';
import { log } from './core/logger.js';
import { openDatabase } from './db/database.js';
import { registerEvents } from './events/index.js';

assertConfig();

const db = openDatabase(config.dbPath);
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMessages],
  // The bot never needs old messages, so don't hold them in memory.
  makeCache: Options.cacheWithLimits({ ...Options.DefaultMakeCacheSettings, MessageManager: 0, PresenceManager: 0 }),
});
const app = createApp({ client, config, db });
registerEvents(app);

const imported = app.settings.importLegacy(config.legacySettingsPath);
if (imported) log.info('Database', `Imported settings for ${imported} server(s) from guildSettings.json`);

let closing = false;
async function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  log.info('Process', 'Shutting down');
  try {
    app.sessions.stop();
    app.panel.stop();
    app.sessions.saveAll();
    await app.sessions.leaveAll();
    await client.destroy();
    db.close();
  } finally {
    process.exit(code);
  }
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
process.on('unhandledRejection', (reason) => log.error('Process', 'Unhandled rejection', reason));
process.on('uncaughtException', (err) => {
  log.error('Process', 'Uncaught exception', err);
  shutdown(1);
});

client.login(config.token).catch((err) => {
  log.error('Discord', `Login failed: ${err.message}`);
  shutdown(1);
});
