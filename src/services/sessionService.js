import { log } from '../core/logger.js';

const MAX_AGE_MS = 6 * 60 * 60 * 1000;
const SAVE_EVERY_MS = 10_000;

/** Saves what each server is playing, so a restart can pick up where it left off. */
export function createSessionService({ client, manager, settings, sessions, players }) {
  let timer = null;
  let restoring = false;

  function save(player) {
    const { current, tracks, previous } = player.queue;
    if (!current && !tracks.length) return sessions.delete(player.guildId);
    return sessions.save(player.guildId, {
      voiceChannelId: player.voiceChannelId,
      textChannelId: player.textChannelId,
      // Our own empty-channel pause isn't kept: presence re-applies it after a restore.
      paused: player.paused && !player.getData('autoPaused'),
      position: player.position,
      current,
      tracks,
      previous: previous.slice(0, 10),
    });
  }

  function saveAll() {
    for (const player of manager.players.values()) {
      try {
        if (player.voiceChannelId) save(player);
      } catch (err) {
        log.warn('Session', `Save failed for ${player.guildId}: ${err.message}`);
      }
    }
  }

  function channelFor(guildId, channelId) {
    const channel = client.guilds.cache.get(guildId)?.channels.cache.get(channelId);
    return channel?.isVoiceBased() ? channel : null;
  }

  /** After a restart Discord may still list the bot in voice; rejoining would then give no audio. */
  async function leaveStale(guildId) {
    const guild = client.guilds.cache.get(guildId);
    if (players.get(guildId) || !guild?.members.me?.voice?.channelId) return;
    guild.shard.send({ op: 4, d: { guild_id: guildId, channel_id: null, self_mute: false, self_deaf: false } });
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  /** Songs not looked up yet lose their lookup function when saved as JSON. */
  const revive = (track) =>
    track.encoded ? track : manager.utils.buildUnresolvedTrack(track.info, track.requester);

  async function restoreOne(session) {
    const channel = channelFor(session.guildId, session.voiceChannelId);
    const listening = channel?.members.some((member) => !member.user.bot);
    const stale = Date.now() - session.updatedAt > MAX_AGE_MS;
    if (!channel || stale || (!listening && !settings.get(session.guildId).stayConnected)) {
      sessions.delete(session.guildId);
      return;
    }
    await leaveStale(session.guildId);
    const player = await players.join(session.guildId, channel, session.textChannelId);
    await players.lock(session.guildId, async () => {
      // Someone may have started playing while we were reconnecting.
      if (player.queue.current || player.queue.tracks.length) return;
      players.clearIdle(session.guildId);
      player.queue.previous.push(...(session.previous ?? []).map(revive));
      if (session.tracks?.length) await player.queue.add(session.tracks.map(revive));
      const current = session.current;
      if (!current) return player.play({ paused: false });
      const { isSeekable, isStream, duration } = current.info;
      const position = isSeekable && !isStream ? Math.max(0, Math.min(session.position, duration - 1000)) : 0;
      player.setData('resumedAt', position);
      await player.play({ clientTrack: current, position, paused: session.paused });
      player.paused = session.paused;
    });
  }

  /** Restores saved queues, then rejoins 24/7 channels that had nothing playing. */
  async function restore() {
    if (restoring) return;
    restoring = true;
    try {
      for (const session of sessions.all()) {
        await restoreOne(session).catch((err) => log.warn('Session', `Restore failed for ${session.guildId}: ${err.message}`));
      }
      for (const saved of settings.listStayConnected()) {
        const channel = channelFor(saved.guildId, saved.voiceChannelId);
        if (!channel || players.get(saved.guildId)) continue;
        await leaveStale(saved.guildId);
        await players.join(saved.guildId, channel, null).catch((err) => log.warn('Session', `24/7 rejoin failed: ${err.message}`));
      }
    } finally {
      restoring = false;
    }
  }

  return {
    save,
    saveAll,
    restore,
    /** Leaves voice on shutdown without treating it as someone removing the bot. */
    async leaveAll() {
      client.removeAllListeners('raw');
      await Promise.allSettled([...manager.players.values()].map((player) => player.disconnect(true)));
      await new Promise((resolve) => setTimeout(resolve, 500));
    },
    delete: (guildId) => sessions.delete(guildId),
    start() {
      timer = setInterval(saveAll, SAVE_EVERY_MS);
      timer.unref?.();
    },
    stop: () => clearInterval(timer),
  };
}
