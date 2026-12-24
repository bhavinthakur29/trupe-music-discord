import { PermissionFlagsBits } from 'discord.js';
import { UserError } from '../core/errors.js';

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
