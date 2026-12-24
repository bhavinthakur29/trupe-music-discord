import { ChannelType, SlashCommandBuilder } from 'discord.js';
import { requireFree, requireJoinable, requireVoice } from '../services/permissions.js';
import { card } from '../ui/embeds.js';

const target = ({ interaction, member }) => interaction.options.getChannel('channel') ?? requireVoice(member);

const join = {
  data: new SlashCommandBuilder()
    .setName('join')
    .setDescription('Join your voice channel, or one you choose')
    .addChannelOption((o) =>
      o.setName('channel').setDescription('Voice channel').addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)
    ),
  defer: true,
  check(ctx) {
    requireJoinable(target(ctx));
    const player = ctx.app.players.get(ctx.guildId);
    if (player && player.voiceChannelId !== target(ctx).id) requireFree(ctx.member, player);
  },
  async run(ctx) {
    const channel = target(ctx);
    await ctx.app.players.join(ctx.guildId, channel, ctx.interaction.channelId);
    return card('Joined', `Joined <#${channel.id}>.`);
  },
};

const leave = {
  data: new SlashCommandBuilder().setName('leave').setDescription('Disconnect from the voice channel'),
  defer: true,
  check({ app, member, guildId }) {
    requireFree(member, app.players.need(guildId));
  },
  async run({ app, guildId }) {
    await app.players.leave(guildId);
    return card('Left', 'Disconnected from the voice channel.');
  },
};

export default [join, leave];
