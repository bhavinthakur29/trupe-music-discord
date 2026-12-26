import { UserError } from '../core/errors.js';

export const MAX_PLAYLISTS = 20;
export const MAX_PLAYLIST_TRACKS = 200;

const clean = (name) => name.trim().replace(/\s+/g, ' ');

/** Each person's saved queues. They follow the user to any server the bot is in. */
export function createPlaylistService({ repository, manager, players }) {
  function find(userId, name) {
    const playlist = repository.get(userId, clean(name));
    if (!playlist) throw new UserError('You have no playlist with that name. See `/playlist list`.');
    return playlist;
  }

  return {
    list: (userId) => repository.list(userId),
    find,

    /** Saves the current song and everything waiting. The same name replaces the old one. */
    save(guildId, userId, rawName) {
      const name = clean(rawName);
      if (!name) throw new UserError('Give the playlist a name.');
      const { current, tracks } = players.need(guildId).queue;
      const all = [current, ...tracks].filter(Boolean);
      if (!all.length) throw new UserError('There is nothing to save yet.');
      const replaced = Boolean(repository.get(userId, name));
      if (!replaced && repository.list(userId).length >= MAX_PLAYLISTS) {
        throw new UserError(`You can keep ${MAX_PLAYLISTS} playlists. Delete one first.`);
      }
      const saved = all.slice(0, MAX_PLAYLIST_TRACKS).map(({ encoded, info, pluginInfo }) => ({ encoded, info, pluginInfo }));
      repository.save(userId, name, saved);
      return { name, count: saved.length, left: all.length - saved.length, replaced };
    },

    delete(userId, name) {
      const playlist = find(userId, name);
      repository.delete(userId, playlist.name);
      return playlist.name;
    },

    /** Saved songs as queue entries for whoever is loading them. */
    load(userId, name, requester) {
      const playlist = find(userId, name);
      const tracks = playlist.tracks.map((track) =>
        track.encoded ? { ...track, requester } : manager.utils.buildUnresolvedTrack(track.info, requester)
      );
      return { name: playlist.name, tracks };
    },

    /** Autocomplete choices for the name option. */
    suggest(userId, typed) {
      const query = typed.trim().toLowerCase();
      return repository
        .list(userId)
        .filter((p) => p.name.toLowerCase().includes(query))
        .slice(0, 25)
        .map((p) => ({ name: `${p.name} (${p.count})`, value: p.name }));
    },
  };
}
