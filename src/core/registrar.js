import { REST, Routes } from 'discord.js';
import { log } from './logger.js';

/** With OWNER_GUILD_ID set, owner commands appear only in that server. */
export async function syncCommands(config, commands) {
  const rest = new REST({ version: '10' }).setToken(config.token);
  const all = [...commands.values()];
  const isPrivate = (c) => c.owner && config.ownerGuildId;
  const body = all.filter((c) => !isPrivate(c)).map((c) => c.data.toJSON());
  await rest.put(Routes.applicationCommands(config.clientId), { body });
  if (config.ownerGuildId) {
    await rest.put(Routes.applicationGuildCommands(config.clientId, config.ownerGuildId), {
      body: all.filter(isPrivate).map((c) => c.data.toJSON()),
    });
  }
  log.info('Commands', `Registered ${all.length} slash commands`);
}
