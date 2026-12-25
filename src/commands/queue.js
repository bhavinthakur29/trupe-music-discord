import { SlashCommandBuilder } from 'discord.js';
import { requireSameChannel } from '../services/permissions.js';
import { card, titleOf } from '../ui/embeds.js';

const command = (name, description) => new SlashCommandBuilder().setName(name).setDescription(description);
const inChannel = ({ app, member, guildId }) => requireSameChannel(member, app.players.get(guildId));
const position = (name, description) => (o) =>
  o.setName(name).setDescription(description).setRequired(true).setMinValue(1);

/** Queue edits share one shape: check the channel, change the queue, redraw the panel. */
const edit = (data, run) => ({
  data,
  defer: true,
  check: inChannel,
  async run(ctx) {
    const reply = await run(ctx);
    ctx.app.panel.refresh(ctx.guildId);
    return reply;
  },
});

export default [
  edit(command('shuffle', 'Shuffle the upcoming tracks'), async ({ app, guildId }) => {
    const count = await app.players.shuffle(guildId);
    return card('Shuffled', `Mixed up **${count}** tracks.`);
  }),
  edit(
    command('remove', 'Remove a track from the queue').addIntegerOption(position('position', 'Number shown in /queue')),
    async ({ app, interaction, guildId }) => {
      const track = await app.players.remove(guildId, interaction.options.getInteger('position', true));
      return card('Removed', `**${titleOf(track)}**`);
    }
  ),
  edit(
    command('move', 'Move a track to another place in the queue')
      .addIntegerOption(position('from', 'Current number in /queue'))
      .addIntegerOption(position('to', 'New number')),
    async ({ app, interaction, guildId }) => {
      const to = interaction.options.getInteger('to', true);
      const result = await app.players.move(guildId, interaction.options.getInteger('from', true), to);
      return card('Moved', `**${titleOf(result.track)}** is now number **${result.position}**.`);
    }
  ),
  edit(command('clear', 'Remove all upcoming tracks'), async ({ app, guildId }) => {
    const count = await app.players.clear(guildId);
    return card('Queue cleared', `Removed **${count}** tracks. The current song keeps playing.`);
  }),
];
