/**
 * Register slash commands with Discord (without starting the bot).
 * Run: node scripts/register-commands.js
 * Always registers slash commands globally.
 */

import 'dotenv/config';
import { config } from '../src/config/index.js';
import { syncGlobalSlashCommands } from '../src/handlers/commandRegistrar.js';
import { loadCommands } from '../src/handlers/commandLoader.js';

const token = config.token?.trim();
const clientId = config.clientId?.trim();

if (!token || !clientId) {
  console.error('Missing DISCORD_TOKEN or CLIENT_ID in .env');
  process.exit(1);
}

const commandList = await loadCommands();

try {
  console.log('Loaded commands:', [...commandList.keys()].sort().join(', '));
  await syncGlobalSlashCommands({
    token,
    applicationId: clientId,
    commands: commandList,
    logger: console,
  });
  console.log('Done. Global slash commands may take up to 1 hour to appear in Discord.');
} catch (err) {
  console.error('Registration failed:', err.message);
  if (err.code === 50001) console.error('Ensure the bot has the applications.commands scope and is invited with it.');
  process.exit(1);
}
