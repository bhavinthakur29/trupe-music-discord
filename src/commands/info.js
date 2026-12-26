import { SlashCommandBuilder } from 'discord.js';
import { card, queueView } from '../ui/embeds.js';
import { requireVoice } from '../services/permissions.js';

const command = (name, description) => new SlashCommandBuilder().setName(name).setDescription(description);

/** Shows the live panel and makes it the server's only one. */
const showPanel = (name, description, check) => ({
  data: command(name, description),
  check,
  async run({ app, guildId }) {
    return { ...app.panel.view(guildId), onSent: (message) => app.panel.adopt(guildId, message) };
  },
});

const player = showPanel('player', 'Open the music player', ({ member }) => requireVoice(member));
const nowplaying = showPanel('nowplaying', 'Show the current track', ({ app, guildId }) => app.players.needTrack(guildId));

const queue = {
  data: command('queue', 'Show the queue'),
  async run({ app, guildId }) {
    return queueView(app.players.get(guildId));
  },
};

const ping = {
  data: command('ping', 'Show bot latency'),
  private: () => true,
  async run({ app, interaction }) {
    const delay = Math.max(0, Date.now() - interaction.createdTimestamp);
    const pings = [...app.manager.nodeManager.nodes.values()]
      .filter((node) => node.connected && node.heartBeatPing >= 0)
      .map((node) => `${node.id} **${Math.round(node.heartBeatPing)}ms**`);
    const gateway = app.client.ws.ping >= 0 ? `${Math.round(app.client.ws.ping)}ms` : 'measuring…';
    return card('Pong', `Received after: **${delay}ms**\nDiscord gateway: **${gateway}**\nLavalink: ${pings.join(', ') || 'offline'}`);
  },
};

const help = {
  data: command('help', 'What can this bot do?'),
  private: () => true,
  async run() {
    return card('Help', HELP_TEXT);
  },
};

export const HELP_TEXT = [
  '**Voice** · `/join` `/leave` `/24x7`',
  '**Playback** · `/play` `/pause` `/resume` `/skip` `/stop` `/seek`',
  '**Queue** · `/queue` `/nowplaying` `/player`',
  '**Edit queue** · `/playnext` `/shuffle` `/move` `/remove` `/clear` `/jump`',
  '**Sound** · `/volume` `/loop` `/filter` `/equalizer`',
  '**Playlists** · `/playlist` save, play, list, delete',
  '**Settings** · `/settings` `/dj`',
].join('\n');

export default [player, nowplaying, queue, ping, help];
