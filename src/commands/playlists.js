import { SlashCommandBuilder } from 'discord.js';
import { card } from '../ui/embeds.js';
import { requireVoice } from '../services/permissions.js';
import { MAX_PLAYLIST_TRACKS } from '../services/playlistService.js';
import { addedReply, canAdd } from './playback.js';

const nameOption = (description, autocomplete) => (o) =>
  o.setName('name').setDescription(description).setRequired(true).setMaxLength(50).setAutocomplete(autocomplete);

const actions = {
  async save({ app, interaction, user, guildId }) {
    const result = app.playlists.save(guildId, user.id, interaction.options.getString('name', true));
    const more = result.left ? ` Only the first ${MAX_PLAYLIST_TRACKS} are kept.` : '';
    return card(result.replaced ? 'Playlist updated' : 'Playlist saved', `**${result.name}** · ${result.count} tracks.${more}`);
  },

  async play({ app, interaction, member, user, guildId }) {
    const saved = app.playlists.load(user.id, interaction.options.getString('name', true), interaction.user);
    const result = await app.players.play({
      guildId,
      channel: requireVoice(member),
      textChannelId: interaction.channelId,
      saved,
      requester: interaction.user,
    });
    return addedReply(app, guildId, result);
  },

  async list({ app, user }) {
    const lines = app.playlists.list(user.id).map((p) => `**${p.name}** · ${p.count} tracks`);
    return card('Your playlists', lines.join('\n') || 'None yet. Queue some songs, then use `/playlist save`.');
  },

  async delete({ app, interaction, user }) {
    const name = app.playlists.delete(user.id, interaction.options.getString('name', true));
    return card('Playlist deleted', `**${name}**`);
  },
};

const playlist = {
  data: new SlashCommandBuilder()
    .setName('playlist')
    .setDescription('Save queues and play them again')
    .addSubcommand((s) =>
      s.setName('save').setDescription('Save the current song and queue').addStringOption(nameOption('Playlist name', true))
    )
    .addSubcommand((s) =>
      s.setName('play').setDescription('Add a saved playlist to the queue').addStringOption(nameOption('Which playlist', true))
    )
    .addSubcommand((s) => s.setName('list').setDescription('Show your playlists'))
    .addSubcommand((s) =>
      s.setName('delete').setDescription('Delete a playlist').addStringOption(nameOption('Which playlist', true))
    ),
  private: (interaction) => interaction.options.getSubcommand() !== 'play',
  defer: true,
  check(ctx) {
    const action = ctx.interaction.options.getSubcommand();
    if (action === 'play') {
      ctx.app.playlists.find(ctx.user.id, ctx.interaction.options.getString('name', true));
      canAdd(ctx);
    }
  },
  run: (ctx) => actions[ctx.interaction.options.getSubcommand()](ctx),
};

export default [playlist];
