import { LavalinkManager } from 'lavalink-client';
import { log } from '../core/logger.js';

export function createManager(client, config) {
  const manager = new LavalinkManager({
    nodes: config.nodes.map((node) => ({
      ...node,
      // Some nodes don't report their sources, which would block searches.
      autoChecks: { sourcesValidations: false, pluginValidations: false },
    })),
    sendToShard: (guildId, payload) => client.guilds.cache.get(guildId)?.shard?.send(payload),
    client: { id: config.clientId, username: 'Trupe' },
    autoSkip: true,
    playerOptions: {
      applyVolumeAsFilter: false,
      // A retry counts as a second error, so allow more before the library gives up on the player.
      maxErrorsPerTime: { threshold: 35_000, maxAmount: 8 },
      defaultSearchPlatform: 'ytsearch',
      // A manual disconnect is respected: the player is destroyed, not reconnected.
      onDisconnect: { autoReconnect: false, destroyPlayer: true },
      // Idle timeouts are handled per server in playerService (24/7 must not time out).
      requesterTransformer: (user) => (user?.id ? { id: user.id, username: user.username } : user),
    },
  });

  client.on('raw', (data) => {
    Promise.resolve(manager.sendRawData(data)).catch((err) => log.error('Lavalink', 'Voice update failed', err));
  });
  manager.nodeManager.on('error', (node, err) => log.warn('Lavalink', `Node ${node.id}: ${err?.message ?? err}`));
  manager.nodeManager.on('disconnect', (node) => log.warn('Lavalink', `Node ${node.id} disconnected`));
  manager.nodeManager.on('reconnecting', (node) => log.info('Lavalink', `Node ${node.id} reconnecting`));
  return manager;
}
