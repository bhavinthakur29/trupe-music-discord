import { log } from '../core/logger.js';

export const listenersIn = (guild, channelId) =>
  guild?.channels.cache.get(channelId)?.members.filter((member) => !member.user.bot).size ?? 0;

/**
 * Pauses when the last listener leaves and resumes when someone returns.
 * Outside 24/7 mode it also leaves the channel after a grace period.
 */
export function createPresenceService({ client, settings, players, panel, config }) {
  const timers = new Map();

  function clear(guildId) {
    clearTimeout(timers.get(guildId));
    timers.delete(guildId);
  }

  const isEmpty = (guildId) => {
    const player = players.get(guildId);
    return Boolean(player) && listenersIn(client.guilds.cache.get(guildId), player.voiceChannelId) === 0;
  };

  async function check(guildId) {
    const player = players.get(guildId);
    if (!player) return clear(guildId);

    if (!isEmpty(guildId)) {
      clear(guildId);
      if (await players.autoResume(guildId)) panel.refresh(guildId);
      return;
    }

    if (await players.autoPause(guildId)) panel.refresh(guildId);
    if (settings.get(guildId).stayConnected) return clear(guildId);
    if (timers.has(guildId)) return;
    const timer = setTimeout(() => {
      timers.delete(guildId);
      if (!isEmpty(guildId) || settings.get(guildId).stayConnected) return;
      players.leaveEmpty(guildId).catch((err) => log.warn('Presence', err.message));
    }, config.emptyLeaveMs ?? 180_000);
    timer.unref?.();
    timers.set(guildId, timer);
  }

  return {
    clear,
    check: (guildId) => check(guildId).catch((err) => log.warn('Presence', err.message)),
  };
}
