import { log } from '../core/logger.js';

const TTL = 5 * 60_000;
const MAX_CACHED = 100;

const clip = (text) => (text.length > 100 ? `${text.slice(0, 99)}…` : text);

/** Suggestions for /play. Waits for a pause in typing so each letter isn't a search. */
export function createSearchService({ manager, delayMs = 350, timeoutMs = 2200 }) {
  const cache = new Map();
  const latest = new Map();
  const wait = (ms, value) => new Promise((resolve) => setTimeout(resolve, ms, value).unref?.());

  async function lookup(query, requester) {
    const node = [...manager.nodeManager.nodes.values()].find((n) => n.connected);
    if (!node) return [];
    const response = await node.search({ query, source: 'ytsearch' }, requester);
    return (response?.tracks ?? []).slice(0, 8).map(({ info }) => ({
      name: clip(`${info.title} · ${info.author}`),
      value: info.uri && info.uri.length <= 100 ? info.uri : info.title.slice(0, 100),
    }));
  }

  return {
    async suggest(input, user) {
      const query = input.trim();
      const ticket = Symbol();
      latest.set(user.id, ticket);
      if (query.length < 3 || /^(https?:\/\/|spotify:)/i.test(query)) return [];
      const key = query.toLowerCase();
      const hit = cache.get(key);
      if (hit && Date.now() - hit.at < TTL) return hit.choices;
      await wait(delayMs);
      if (latest.get(user.id) !== ticket) return []; // they kept typing
      try {
        const choices = await Promise.race([lookup(query, user), wait(timeoutMs, [])]);
        if (choices.length) {
          cache.set(key, { at: Date.now(), choices });
          if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value);
        }
        return choices;
      } catch (err) {
        log.warn('Search', `Suggestions failed: ${err.message}`);
        return [];
      }
    },
  };
}
