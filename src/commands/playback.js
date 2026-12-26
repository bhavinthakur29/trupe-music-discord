import { SlashCommandBuilder } from 'discord.js';
import { requireDj, requireFree, requireJoinable, requireSameChannel, requireVoice } from '../services/permissions.js';
import { UserError } from '../core/errors.js';
import { parseSpotify } from '../services/spotifyService.js';
import { addedCard, card, titleOf } from '../ui/embeds.js';
import { formatTime, parseTime } from '../ui/format.js';

const command = (name, description) => new SlashCommandBuilder().setName(name).setDescription(description);

const queryOption = (o) =>
  o.setName('query').setDescription('Link or search words').setRequired(true).setMaxLength(500).setAutocomplete(true);

/** For actions that override what others are hearing. */
const takeOver = (ctx) => {
  inChannel(ctx);
  requireDj(ctx.app, ctx.member, ctx.guildId);
};

/** Playback controls all require being in the bot's channel. */
const inChannel = ({ app, member, guildId }) => requireSameChannel(member, app.players.get(guildId));

const skipReply = (userId, result) => {
  const after = result.next ? `Up next: **${titleOf(result.next)}**` : 'The queue is now empty.';
  return card('Skipped', `<@${userId}> skipped **${titleOf(result.skipped)}**.\n${after}`);
};

/** Anything that adds music: be in a voice channel, and the bot's one if it's busy. */
export function canAdd({ app, member, guildId }) {
  const channel = requireVoice(member);
  requireJoinable(channel);
  const player = app.players.get(guildId);
  if (player) requireSameChannel(member, player);
}

/** A new session shows the player; otherwise say what was queued. */
export function addedReply(app, guildId, result) {
  app.panel.refresh(guildId);
  if (!result.startedNow) return addedCard(result);
  return { ...app.panel.view(guildId), onSent: (message) => app.panel.adopt(guildId, message) };
}

const play = {
  data: command('play', 'Play a track by URL or search').addStringOption(queryOption),
  defer: true,
  check(ctx) {
    const { app, interaction, user } = ctx;
    if (parseSpotify(interaction.options.getString('query', true).trim()) && user.id !== app.config.ownerId) {
      throw new UserError('Spotify links are only available to the bot owner.');
    }
    canAdd(ctx);
  },
  async run({ app, interaction, member, guildId }, { next = false } = {}) {
    const query = interaction.options.getString('query', true).trim();
    if (!query) throw new UserError('Give me a link or something to search for.');
    const result = await app.players.play({
      guildId,
      channel: requireVoice(member),
      textChannelId: interaction.channelId,
      query,
      requester: interaction.user,
      next,
    });
    return addedReply(app, guildId, result);
  },
};

const pause = {
  data: command('pause', 'Pause playback'),
  defer: true,
  check: inChannel,
  async run({ app, guildId }) {
    await app.players.pause(guildId);
    app.panel.refresh(guildId);
    return card('Paused', 'Use `/resume` to continue.');
  },
};

const resume = {
  data: command('resume', 'Resume playback'),
  defer: true,
  check: inChannel,
  async run({ app, guildId }) {
    await app.players.resume(guildId);
    app.panel.refresh(guildId);
    return card('Resumed');
  },
};

const skip = {
  data: command('skip', 'Skip the current track'),
  defer: true,
  check: inChannel,
  async run({ app, guildId, member, user }) {
    const result = await app.players.voteSkip(guildId, member);
    if (result.voted) {
      return card('Vote to skip', `**${result.votes} of ${result.needed}** votes to skip **${titleOf(result.track)}**.`);
    }
    return skipReply(user.id, result);
  },
};

const playnext = {
  ...play,
  data: command('playnext', 'Add a track to the front of the queue').addStringOption(queryOption),
  check(ctx) {
    play.check(ctx);
    requireDj(ctx.app, ctx.member, ctx.guildId);
  },
  run: (ctx) => play.run(ctx, { next: true }),
};

const stop = {
  data: command('stop', 'Stop playback and clear the queue'),
  defer: true,
  check: takeOver,
  async run({ app, guildId }) {
    const { left } = await app.players.stop(guildId);
    return card('Stopped', left ? 'Queue cleared and I left the channel.' : 'Queue cleared. Staying here (24/7 is on).');
  },
};

const seek = {
  data: command('seek', 'Jump to a position in the current track').addStringOption((o) =>
    o.setName('time').setDescription('e.g. 90, 1:30 or 1:02:00').setRequired(true)
  ),
  defer: true,
  check(ctx) {
    takeOver(ctx);
    parseTime(ctx.interaction.options.getString('time', true));
  },
  async run({ app, interaction, guildId }) {
    const position = await app.players.seek(guildId, parseTime(interaction.options.getString('time', true)));
    app.panel.refresh(guildId);
    return card('Seek', `Jumped to **${formatTime(position)}**.`);
  },
};

export default [play, playnext, pause, resume, skip, stop, seek];
