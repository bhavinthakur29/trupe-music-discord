import { SlashCommandBuilder } from 'discord.js';
import { UserError } from '../core/errors.js';
import { card } from '../ui/embeds.js';

const ownerOnly = (name, description, run) => ({
  data: new SlashCommandBuilder().setName(name).setDescription(description),
  owner: true,
  private: () => true,
  check({ app, user }) {
    if (user.id !== app.config.ownerId) throw new UserError("You don't have permission to use this command.");
  },
  run,
});

const servers = ownerOnly('servers', 'List servers the bot is in (owner only)', async ({ app }) => {
  const list = [...app.client.guilds.cache.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((guild, i) => `${i + 1}. ${guild.name}`)
    .join('\n');
  return card(`Servers (${app.client.guilds.cache.size})`, list.slice(0, 4000) || 'None.');
});

const uptime = ownerOnly('uptime', 'How long the bot has been running (owner only)', async () => {
  const started = Math.floor(Date.now() / 1000 - process.uptime());
  return card('Uptime', `Started <t:${started}:R>.`);
});

export default [servers, uptime];
