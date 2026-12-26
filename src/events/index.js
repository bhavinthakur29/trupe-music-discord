import { ActivityType, Events } from 'discord.js';
import { commands } from '../commands/index.js';
import { HELP_TEXT } from '../commands/info.js';
import { log } from '../core/logger.js';
import { handleAutocomplete } from '../interactions/autocomplete.js';
import { handleButton } from '../interactions/buttons.js';
import { handleCommand } from '../interactions/commandRouter.js';
import { syncCommands } from '../core/registrar.js';
import { card } from '../ui/embeds.js';

export function registerEvents(app) {
  const { client, config } = app;

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.inCachedGuild()) return;
    if (interaction.isAutocomplete()) return handleAutocomplete(app, interaction);
    if (interaction.isButton()) return handleButton(app, interaction);
    if (!interaction.isChatInputCommand()) return;
    const command = commands.get(interaction.commandName);
    if (command) await handleCommand(app, command, interaction);
  });

  // Someone joined, left or moved: pause, resume or start the leave timer.
  client.on(Events.VoiceStateUpdate, (before, after) => {
    if (before.channelId !== after.channelId) app.presence.check(after.guild.id);
  });

  client.on(Events.MessageCreate, (message) => {
    const direct = { ignoreEveryone: true, ignoreRoles: true, ignoreRepliedUser: true };
    if (message.author.bot || !message.mentions.has(client.user, direct)) return;
    message.reply(card('Help', HELP_TEXT)).catch(() => {});
  });

  client.once(Events.ClientReady, async () => {
    log.info('Discord', `Logged in as ${client.user.tag} in ${client.guilds.cache.size} server(s)`);
    client.user.setPresence({ activities: [{ name: 'High Quality Music', type: ActivityType.Listening }] });
    if (config.registerOnStart) {
      await syncCommands(config, commands).catch((err) => log.error('Commands', `Registration failed: ${err.message}`));
    }
    app.sessions.start();
    app.panel.start(app.manager);
    await app.manager.init({ id: client.user.id, username: client.user.username });
  });

  client.on(Events.Error, (err) => log.error('Discord', err.message));
  client.on(Events.ShardDisconnect, (event, shard) => log.warn('Discord', `Shard ${shard} disconnected (${event.code})`));
  client.on(Events.ShardReconnecting, (shard) => log.info('Discord', `Shard ${shard} reconnecting`));
}
