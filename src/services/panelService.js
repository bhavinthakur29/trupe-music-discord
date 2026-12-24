import { log } from '../core/logger.js';
import { panelView } from '../ui/panel.js';

const PROGRESS_EVERY_MS = 15_000;
const DEBOUNCE_MS = 400;
/** Unknown channel, unknown message, missing access, missing permissions. */
const GONE = new Set([10003, 10008, 50001, 50013]);

/** Keeps exactly one up-to-date player panel per server. */
export function createPanelService({ client, settings, players }) {
  const pending = new Map();
  let timer = null;

  const view = (guildId) => panelView(players.get(guildId));

  function saved(guildId) {
    const { panelChannelId: channelId, panelMessageId: messageId } = settings.get(guildId);
    const channel = channelId && client.channels.cache.get(channelId);
    return channel && messageId ? { channel, messageId } : null;
  }

  async function edit(guildId, payload) {
    const panel = saved(guildId);
    if (!panel) return;
    try {
      await panel.channel.messages.edit(panel.messageId, payload);
    } catch (err) {
      if (GONE.has(err.code)) settings.set(guildId, { panelChannelId: null, panelMessageId: null });
      else log.warn('Panel', `Update failed: ${err.message}`);
    }
  }

  /** Makes `message` the server's panel and removes the previous one. */
  function adopt(guildId, message) {
    const old = saved(guildId);
    if (old?.messageId === message.id) return;
    settings.set(guildId, { panelChannelId: message.channelId, panelMessageId: message.id });
    old?.channel.messages.delete(old.messageId).catch(() => {});
  }

  function refresh(guildId) {
    if (pending.has(guildId)) return;
    pending.set(
      guildId,
      setTimeout(() => {
        pending.delete(guildId);
        edit(guildId, view(guildId));
      }, DEBOUNCE_MS)
    );
  }

  return {
    view,
    adopt,
    refresh,
    /** Shows a final state with the buttons disabled. */
    close(guildId) {
      clearTimeout(pending.get(guildId));
      pending.delete(guildId);
      return edit(guildId, panelView(null));
    },
    start(manager) {
      timer = setInterval(() => {
        for (const player of manager.players.values()) {
          if (player.queue.current && !player.paused) refresh(player.guildId);
        }
      }, PROGRESS_EVERY_MS);
      timer.unref?.();
    },
    stop: () => clearInterval(timer),
  };
}
