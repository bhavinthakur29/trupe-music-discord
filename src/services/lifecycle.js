import { log } from '../core/logger.js';
import { errorEmbed, titleOf } from '../ui/embeds.js';

const NOTICE_MS = 20_000;

/** Reacts to what Lavalink reports: track changes, failures, disconnects and node restarts. */
export function bindLifecycle({ client, manager, settings, players, sessions, panel, presence }) {
  const connected = new Set();
  const recovering = new Set();

  const notify = (player, text) => {
    const channel = player.textChannelId && client.channels.cache.get(player.textChannelId);
    channel
      ?.send({ embeds: [errorEmbed(text)] })
      .then((message) => setTimeout(() => message.delete().catch(() => {}), NOTICE_MS).unref?.())
      .catch(() => {});
  };

  manager.on('trackStart', (player) => {
    players.clearIdle(player.guildId);
    sessions.save(player);
    panel.refresh(player.guildId);
    presence.check(player.guildId); // e.g. restored into an empty channel
  });

  manager.on('queueEnd', (player) => {
    sessions.delete(player.guildId);
    players.armIdle(player.guildId);
    panel.refresh(player.guildId);
  });

  /** Tracks already given their one quiet retry. */
  const retried = new WeakSet();

  manager.on('trackError', (player, track, payload) => {
    const reason = String(payload?.exception?.message ?? payload?.message ?? 'Playback error').split('\n')[0];
    // Failed before it really started: try once more without bothering anyone.
    // A song resumed after a restart starts partway through, so judge it from there.
    const resumedAt = player.getData('resumedAt');
    const justStarted = player.position < 3000 || (resumedAt > 0 && Math.abs(player.position - resumedAt) < 5000);
    const early = track && player.queue.current === track && justStarted;
    if (early && !retried.has(track)) {
      retried.add(track);
      player.setData('resumedAt', null);
      log.info('Track', `Retrying "${track.info?.title}": ${reason}`);
      // The library moves to the next queued track next, so put this one there.
      player.queue.tracks.unshift(track);
      player.queue.current = null; // stops queue loop from adding a second copy
      return;
    }
    log.warn('Track', `Gave up on "${track?.info?.title}": ${reason}`);
    // Drop it, so loop mode can't keep replaying a broken track.
    if (early) player.queue.current = null;
    notify(player, track ? `Couldn't play **${titleOf(track)}**, skipping it.` : "Couldn't find a song, skipping it.");
  });

  manager.on('trackEnd', (player, track, payload) => {
    if (track && payload?.reason === 'finished') retried.delete(track);
  });

  manager.on('trackStuck', (player, track) => notify(player, `**${titleOf(track)}** got stuck, skipping it.`));

  manager.on('playerDestroy', (player, reason) => {
    const { guildId } = player;
    players.clearIdle(guildId);
    presence.clear(guildId);
    if (recovering.has(guildId)) return;
    sessions.delete(guildId);
    panel.close(guildId);
    if (reason === 'EmptyChannel') return;
    // Someone removed the bot on purpose, so don't come back.
    if (reason === 'Disconnected' || reason === 'ChannelDeleted') {
      settings.set(guildId, { voiceChannelId: null });
      return;
    }
    const saved = settings.get(guildId);
    if (saved.stayConnected && saved.voiceChannelId) {
      setTimeout(() => {
        const channel = client.channels.cache.get(saved.voiceChannelId);
        if (channel && !players.get(guildId)) {
          players.join(guildId, channel, null).catch((err) => log.warn('24/7', err.message));
        }
      }, 2000).unref?.();
    }
  });

  manager.nodeManager.on('connect', (node) => log.info('Lavalink', `Node ${node.id} connected`));

  // Keep the last good position while a node is away.
  manager.nodeManager.on('disconnect', (node) => {
    for (const player of manager.players.values()) if (player.node.id === node.id) sessions.save(player);
  });

  // 'connect' fires before the node can take commands; only 'ready' carries the session.
  manager.nodeManager.on('raw', async (node, payload) => {
    if (payload?.op !== 'ready') return;
    await new Promise((resolve) => setImmediate(resolve)); // let the library store the session id
    // A second 'ready' means the node may have restarted and forgotten its players.
    if (connected.has(node.id) && !payload.resumed) {
      for (const player of [...manager.players.values()].filter((p) => p.node.id === node.id)) {
        recovering.add(player.guildId);
        await player.destroy('NodeRecovery').catch((err) => log.warn('Lavalink', err.message));
        recovering.delete(player.guildId);
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    connected.add(node.id);
    await sessions.restore().catch((err) => log.error('Session', 'Restore failed', err));
  });
}
