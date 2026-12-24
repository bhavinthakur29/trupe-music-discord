import { log } from '../core/logger.js';
import { errorEmbed, titleOf } from '../ui/embeds.js';

/** Reacts to what Lavalink reports: track changes, failures, disconnects and node restarts. */
export function bindLifecycle({ client, manager, settings, players, sessions, panel }) {
  const connected = new Set();
  const recovering = new Set();

  const notify = (player, text) => {
    const channel = player.textChannelId && client.channels.cache.get(player.textChannelId);
    channel?.send({ embeds: [errorEmbed(text)] }).catch(() => {});
  };

  manager.on('trackStart', (player) => {
    players.clearIdle(player.guildId);
    sessions.save(player);
    panel.refresh(player.guildId);
  });

  manager.on('queueEnd', (player) => {
    sessions.delete(player.guildId);
    players.armIdle(player.guildId);
    panel.refresh(player.guildId);
  });

  manager.on('trackError', (player, track, payload) => {
    log.warn('Track', payload?.exception?.message ?? payload?.message ?? 'Playback error');
    notify(player, `Couldn't play **${titleOf(track)}**.`);
  });

  manager.on('trackStuck', (player, track) => notify(player, `**${titleOf(track)}** got stuck, moving on.`));

  manager.on('playerDestroy', (player, reason) => {
    const { guildId } = player;
    players.clearIdle(guildId);
    if (recovering.has(guildId)) return;
    sessions.delete(guildId);
    panel.close(guildId);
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
