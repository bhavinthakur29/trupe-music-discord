import { PermissionFlagsBits } from 'discord.js';
import { UserError } from '../core/errors.js';
import { listenersIn } from './presenceService.js';

export const isManager = (member) => Boolean(member.permissions?.has(PermissionFlagsBits.ManageGuild));

export function requireVoice(member) {
  const channel = member.voice?.channel;
  if (!channel) throw new UserError('Join a voice channel first.');
  return channel;
}

/** For playback controls: you must be listening with the bot. */
export function requireSameChannel(member, player) {
  requireVoice(member);
  if (!player) throw new UserError("I'm not playing anything here.");
  if (player.voiceChannelId !== member.voice.channelId) {
    throw new UserError(`Join <#${player.voiceChannelId}> to control the music.`);
  }
}

const othersListening = (guild, channelId) =>
  Boolean(guild.channels.cache.get(channelId)?.members.some((m) => !m.user.bot));

/** The bot can't be pulled away from other listeners, except by a server manager. */
export function requireFree(member, player) {
  if (!player || player.voiceChannelId === member.voice?.channelId || isManager(member)) return;
  if (othersListening(member.guild, player.voiceChannelId)) {
    throw new UserError(`People are listening in <#${player.voiceChannelId}>. Only a server manager can move or disconnect me.`);
  }
}

export function requireJoinable(channel) {
  if (!channel.isVoiceBased()) throw new UserError('That is not a voice channel.');
  if (!channel.joinable) throw new UserError(`I can't join <#${channel.id}>. Check my permissions and the user limit.`);
}

/** Managers, the bot owner and the DJ role. */
export function isDj(app, member, guildId) {
  const role = app.settings.get(guildId).djRoleId;
  return isManager(member) || member.id === app.config.ownerId || Boolean(role && member.roles?.cache?.has(role));
}

/** Only matters once a DJ role is set, and never for someone listening alone. */
export function mayTakeOver(app, member, guildId) {
  if (!app.settings.get(guildId).djRoleId || isDj(app, member, guildId)) return true;
  const player = app.players.get(guildId);
  return !player || listenersIn(member.guild, player.voiceChannelId) <= 1;
}

export const djOnly = (app, guildId) => new UserError(`Only <@&${app.settings.get(guildId).djRoleId}> can do that.`);

export function requireDj(app, member, guildId) {
  if (!mayTakeOver(app, member, guildId)) throw djOnly(app, guildId);
}

/** Cutting off the current song without a vote: DJs, whoever asked for it, or a lone listener. */
export function requireCutIn(app, member, guildId) {
  const player = app.players.get(guildId);
  if (isDj(app, member, guildId) || player?.queue.current?.requester?.id === member.id) return;
  if (!player || listenersIn(member.guild, player.voiceChannelId) <= 1) return;
  throw new UserError('Others are listening, so only whoever requested this song, a DJ or a server manager can do that.');
}

/** Stricter than requireDj: with no DJ role, only server managers may. */
export function requireSoundAccess(app, member, guildId) {
  if (!isDj(app, member, guildId)) throw new UserError('Only the DJ role or a server manager can change bass and treble.');
}
