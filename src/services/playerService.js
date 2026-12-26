import { ChannelType } from 'discord.js';
import { EQList } from 'lavalink-client';
import { UserError } from '../core/errors.js';
import { createLock } from '../core/lock.js';
import { log } from '../core/logger.js';
import { parseSpotify } from './spotifyService.js';
import { listenersIn } from './presenceService.js';
import { isManager } from './permissions.js';
import { FLAT, TONE_LIMIT, applySound, describeSound, isFlat } from './sound.js';

export const MAX_QUEUE = 500;
export const LOOP_MODES = ['off', 'track', 'queue'];

/** Every change to playback goes through here, so commands and buttons behave the same. */
export function createPlayerService({ client, manager, settings, config, spotify }) {
  const lock = createLock();
  const idleTimers = new Map();
  /** guildId -> { track, voters } for the song being voted on. */
  const skipVotes = new Map();
  /** Recent additions, so their "Remove" button knows what to take out. */
  const additions = new Map();
  let additionCount = 0;

  function remember(guildId, userId, tracks) {
    const id = `${Date.now().toString(36)}-${++additionCount}`;
    additions.set(id, { guildId, userId, tracks });
    if (additions.size > 100) additions.delete(additions.keys().next().value);
    return id;
  }

  const get = (guildId) => manager.getPlayer(guildId);

  function need(guildId) {
    const player = get(guildId);
    if (!player) throw new UserError("I'm not playing anything here.");
    return player;
  }

  function needTrack(guildId) {
    const player = need(guildId);
    if (!player.queue.current) throw new UserError('Nothing is playing right now.');
    return player;
  }

  function clearIdle(guildId) {
    clearTimeout(idleTimers.get(guildId));
    idleTimers.delete(guildId);
  }

  function armIdle(guildId) {
    clearIdle(guildId);
    if (settings.get(guildId).stayConnected) return;
    const timer = setTimeout(() => {
      lock(guildId, async () => {
        const player = get(guildId);
        if (player && !player.queue.current && !player.queue.tracks.length) await player.destroy('QueueEmpty');
      }).catch((err) => log.warn('Player', `Idle disconnect failed: ${err.message}`));
    }, config.idleMs);
    timer.unref?.();
    idleTimers.set(guildId, timer);
  }

  /** Stage channels join as audience, so ask to speak once Discord has registered the join. */
  function unsuppress(guildId) {
    setTimeout(() => {
      const voice = client.guilds.cache.get(guildId)?.members.me?.voice;
      voice?.setSuppressed(false).catch(() => voice.setRequestToSpeak(true).catch(() => {}));
    }, 1500).unref?.();
  }

  async function connect(guildId, channel, textChannelId) {
    if (!manager.useable) throw new UserError('The music server is still connecting. Try again in a moment.');
    let player = get(guildId);
    if (player) {
      if (player.voiceChannelId !== channel.id) {
        player.options.voiceChannelId = player.voiceChannelId;
        await player.changeVoiceState({ voiceChannelId: channel.id });
      }
      if (textChannelId) player.textChannelId = textChannelId;
    } else {
      const saved = settings.get(guildId);
      player = manager.createPlayer({
        guildId,
        voiceChannelId: channel.id,
        textChannelId,
        selfDeaf: true,
        volume: saved.volume,
      });
      await player.setRepeatMode(saved.loop);
      await player.connect();
      if (!isFlat(saved.sound)) {
        await applySound(player, saved.sound).catch((err) => log.warn('Filter', `Couldn't restore sound: ${err.message}`));
      }
      if (!player.queue.current) armIdle(guildId);
    }
    if (channel.type === ChannelType.GuildStageVoice) unsuppress(guildId);
    settings.set(guildId, { voiceChannelId: channel.id });
    return player;
  }

  /** Spotify albums and playlists: queue the names now, find each song when its turn comes. */
  async function fromSpotify(link, requester) {
    const { name, songs } = await spotify.load(link, MAX_QUEUE);
    if (!songs.length) throw new UserError('That Spotify list has no playable songs.');
    const tracks = songs.map((song) => manager.utils.buildUnresolvedTrack(song, requester));
    return { loadType: 'playlist', playlist: { name }, tracks };
  }

  /** The first song is looked up straight away, so a bad match can't stall the start. */
  async function findFirst(player, tracks) {
    for (let i = 0; i < Math.min(tracks.length, 5); i++) {
      if (!manager.utils.isUnresolvedTrack(tracks[i])) return tracks.slice(i);
      try {
        await tracks[i].resolve(player);
        return tracks.slice(i);
      } catch (err) {
        log.warn('Spotify', `No match for a song: ${err.message}`);
      }
    }
    throw new UserError("I couldn't find those songs to play.");
  }

  async function search(player, query, requester) {
    const link = parseSpotify(query);
    if (link?.type === 'short') throw new UserError('Use the full `open.spotify.com` link.');
    if (link && link.type !== 'track') return fromSpotify(link, requester);
    const isUrl = /^https?:\/\//i.test(query);
    let response = await player.search({ query, source: 'ytsearch' }, requester);
    if (!response?.tracks?.length && !isUrl) {
      response = await player.search({ query, source: 'ytmsearch' }, requester);
    }
    if (response?.loadType === 'error') {
      log.warn('Search', response.exception?.message ?? 'Unknown load error');
      throw new UserError('That source refused the request. Try another link or a search.');
    }
    if (!response?.tracks?.length) throw new UserError('No results. Try a different link or search.');
    return response;
  }

  function select(response) {
    if (response.loadType !== 'playlist') return [response.tracks[0]];
    const chosen = response.playlist?.selectedTrack?.info?.identifier;
    const start = chosen ? response.tracks.findIndex((t) => t.info.identifier === chosen) : -1;
    return response.tracks.slice(Math.max(0, start));
  }

  /** Time until a track at `index` in the queue starts, or null if it can't be known. */
  function waitBefore(player, index) {
    const current = player.queue.current;
    const ahead = [current, ...player.queue.tracks.slice(0, index)];
    if (ahead.some((t) => !t || t.info.isStream)) return null;
    return ahead.reduce((sum, t) => sum + (t.info.duration ?? 0), 0) - player.position;
  }

  async function skipNow(player) {
    const skipped = player.queue.current;
    const next = player.queue.tracks[0] ?? null;
    await player.skip(0, false);
    player.paused = false;
    player.setData('autoPaused', false);
    return { skipped, next };
  }

  /** Turns a 1-based /queue number into an index, or explains why it can't. */
  function indexOf(player, position) {
    const count = player.queue.tracks.length;
    if (!count) throw new UserError('There is nothing waiting in the queue.');
    if (position < 1 || position > count) throw new UserError(`Pick a number from 1 to ${count}.`);
    return position - 1;
  }

  /** Locks, edits the upcoming list in place, then lets the library save it. */
  const editQueue = (guildId, change) =>
    lock(guildId, async () => {
      const player = need(guildId);
      const result = await change(player, player.queue.tracks);
      await player.queue.utils.save();
      return result;
    });

  /** Applies first, so a setting the music server rejects is never saved. */
  async function saveSound(guildId, player, sound) {
    if (player) {
      await applySound(player, sound).catch((err) => {
        log.warn('Filter', err.message);
        throw new UserError("The music server couldn't apply that filter.");
      });
    }
    settings.set(guildId, { sound });
  }

  return {
    get,
    need,
    needTrack,
    lock,
    armIdle,
    clearIdle,
    waitBefore,

    join: (guildId, channel, textChannelId) => lock(guildId, () => connect(guildId, channel, textChannelId)),

    async play({ guildId, channel, textChannelId, query, saved, requester, next = false }) {
      const player = await lock(guildId, () => connect(guildId, channel, textChannelId));
      // Search outside the lock so a slow lookup never delays skip or pause.
      clearIdle(guildId); // don't time out in the middle of a slow search
      const found = saved
        ? Promise.resolve({ loadType: 'playlist', playlist: { name: saved.name }, tracks: saved.tracks })
        : search(player, query, requester);
      const response = await found.catch((err) => {
        if (!player.queue.current) armIdle(guildId);
        throw err;
      });
      return lock(guildId, async () => {
        if (get(guildId) !== player) throw new UserError('I was disconnected while searching. Try again.');
        const room = MAX_QUEUE - player.queue.tracks.length;
        if (room <= 0) throw new UserError(`The queue is full (${MAX_QUEUE} tracks).`);
        const startedNow = !player.queue.current;
        let tracks = select(response).slice(0, room);
        if (startedNow) tracks = await findFirst(player, tracks);
        const index = next ? 0 : player.queue.tracks.length;
        const waitMs = startedNow ? 0 : waitBefore(player, index);
        clearIdle(guildId);
        await player.queue.add(tracks, next && player.queue.tracks.length ? 0 : undefined);
        if (startedNow) {
          await player.play({ paused: false });
          player.paused = false;
        }
        return {
          startedNow,
          undoId: startedNow ? null : remember(guildId, requester.id, tracks),
          waitMs,
          position: index + 1,
          added: tracks.length,
          track: tracks[0],
          playlist: response.loadType === 'playlist' ? response.playlist?.name ?? 'playlist' : null,
        };
      });
    },

    pause: (guildId) =>
      lock(guildId, async () => {
        const player = needTrack(guildId);
        player.setData('autoPaused', false);
        if (!player.paused) await player.pause();
      }),

    resume: (guildId) =>
      lock(guildId, async () => {
        const player = needTrack(guildId);
        player.setData('autoPaused', false);
        if (player.paused) await player.resume();
      }),

    togglePause: (guildId) =>
      lock(guildId, async () => {
        const player = needTrack(guildId);
        player.setData('autoPaused', false);
        await (player.paused ? player.resume() : player.pause());
      }),

    skip: (guildId) => lock(guildId, () => skipNow(needTrack(guildId))),

    /** A majority of listeners must agree. Managers, the owner and the requester skip at once. */
    voteSkip: (guildId, member) =>
      lock(guildId, async () => {
        const player = needTrack(guildId);
        const track = player.queue.current;
        const guild = client.guilds.cache.get(guildId);
        const channel = guild?.channels.cache.get(player.voiceChannelId);
        const needed = Math.floor(listenersIn(guild, player.voiceChannelId) / 2) + 1;
        const djRole = settings.get(guildId).djRoleId;
        const instant =
          isManager(member) ||
          member.id === config.ownerId ||
          track.requester?.id === member.id ||
          Boolean(djRole && member.roles?.cache?.has(djRole));
        if (!instant && needed > 1) {
          let vote = skipVotes.get(guildId);
          if (vote?.track !== track) skipVotes.set(guildId, (vote = { track, voters: new Set() }));
          vote.voters.add(member.id);
          // Only people still listening count.
          const votes = [...vote.voters].filter((id) => channel?.members.has(id)).length;
          if (votes < needed) return { voted: true, votes, needed, track };
        }
        skipVotes.delete(guildId);
        return skipNow(player);
      }),

    shuffle: (guildId) =>
      editQueue(guildId, async (player, tracks) => {
        if (tracks.length < 2) throw new UserError('Add at least two tracks to shuffle.');
        for (let i = tracks.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [tracks[i], tracks[j]] = [tracks[j], tracks[i]];
        }
        return tracks.length;
      }),

    /** `allow` runs under the lock, so it judges the track that is really removed. */
    remove: (guildId, position, allow = () => {}) =>
      editQueue(guildId, (player, tracks) => {
        const index = indexOf(player, position);
        allow(tracks[index]);
        return tracks.splice(index, 1)[0];
      }),

    addition: (id) => additions.get(id),

    /** Takes back whatever is still waiting from one addition. */
    undo: (id) => {
      const entry = additions.get(id);
      if (!entry) throw new UserError("That can't be removed from here any more. Use `/remove`.");
      return editQueue(entry.guildId, (player, tracks) => {
        const mine = new Set(entry.tracks);
        const removed = tracks.filter((t) => mine.has(t));
        if (!removed.length) throw new UserError('That is already playing or gone from the queue.');
        for (let i = tracks.length - 1; i >= 0; i--) if (mine.has(tracks[i])) tracks.splice(i, 1);
        additions.delete(id);
        return removed;
      });
    },

    move: (guildId, from, to) =>
      editQueue(guildId, (player, tracks) => {
        const source = indexOf(player, from);
        const target = Math.min(Math.max(to, 1), tracks.length) - 1;
        const [track] = tracks.splice(source, 1);
        tracks.splice(target, 0, track);
        return { track, position: target + 1 };
      }),

    clear: (guildId) =>
      editQueue(guildId, (player, tracks) => {
        if (!tracks.length) throw new UserError('There is nothing waiting in the queue.');
        return tracks.splice(0).length;
      }),

    autoPause: (guildId) =>
      lock(guildId, async () => {
        const player = get(guildId);
        if (!player?.queue.current || player.paused) return false;
        await player.pause();
        player.setData('autoPaused', true);
        return true;
      }),

    /** Only undoes our own pause, never one a person chose. */
    autoResume: (guildId) =>
      lock(guildId, async () => {
        const player = get(guildId);
        if (!player?.getData('autoPaused')) return false;
        player.setData('autoPaused', false);
        if (!player.queue.current || !player.paused) return false;
        await player.resume();
        return true;
      }),

    /** Leaves an empty channel without forgetting it was the last one used. */
    leaveEmpty: (guildId) =>
      lock(guildId, async () => {
        await get(guildId)?.destroy('EmptyChannel');
      }),

    previous: (guildId) =>
      lock(guildId, async () => {
        const player = need(guildId);
        const previous = await player.queue.shiftPrevious();
        if (!previous) throw new UserError('There is no previous track.');
        if (player.queue.current) await player.queue.add(player.queue.current, 0);
        clearIdle(guildId);
        await player.play({ clientTrack: previous, paused: false });
        player.paused = false;
      }),

    /** In 24/7 mode the bot stays in the channel; otherwise it leaves. */
    stop: (guildId) =>
      lock(guildId, async () => {
        const player = need(guildId);
        if (!settings.get(guildId).stayConnected) {
          await player.destroy('Stopped');
          return { left: true };
        }
        await player.setRepeatMode('off');
        await player.stopPlaying(true, false);
        return { left: false };
      }),

    leave: (guildId) =>
      lock(guildId, async () => {
        const player = need(guildId);
        settings.set(guildId, { voiceChannelId: null });
        await player.destroy('Left');
      }),

    seek: (guildId, position) =>
      lock(guildId, async () => {
        const player = needTrack(guildId);
        const { info } = player.queue.current;
        if (!info.isSeekable || info.isStream) throw new UserError("This track can't be seeked.");
        const target = Math.max(0, Math.min(position, info.duration - 1000));
        await player.seek(target);
        return target;
      }),

    setVolume: (guildId, level) =>
      lock(guildId, async () => {
        const player = need(guildId);
        const volume = Math.max(0, Math.min(100, Math.round(level)));
        await player.setVolume(volume);
        settings.set(guildId, { volume });
        return volume;
      }),

    changeVolume(guildId, delta) {
      return this.setVolume(guildId, need(guildId).volume + delta);
    },

    setLoop: (guildId, mode) =>
      lock(guildId, async () => {
        const player = need(guildId);
        await player.setRepeatMode(mode);
        settings.set(guildId, { loop: mode });
        return mode;
      }),

    cycleLoop(guildId) {
      const current = need(guildId).repeatMode;
      return this.setLoop(guildId, LOOP_MODES[(LOOP_MODES.indexOf(current) + 1) % LOOP_MODES.length]);
    },

    filter: (guildId, choice) =>
      lock(guildId, async () => {
        const player = need(guildId);
        const sound = { ...settings.get(guildId).sound };
        if (choice === 'off') Object.assign(sound, { preset: null, effect: null });
        else if (choice === 'Nightcore' || choice === 'Vaporwave') sound.effect = sound.effect === choice ? null : choice;
        else if (EQList[choice]) sound.preset = choice;
        else throw new UserError('Unknown filter.');
        await saveSound(guildId, player, sound);
        return describeSound(sound);
      }),

    activeFilters: (guildId) => {
      need(guildId);
      return describeSound(settings.get(guildId).sound);
    },

    sound: (guildId) => settings.get(guildId).sound,

    /** Bass and treble belong to the server, so they can be set before anything plays. */
    setTone: (guildId, { bass, treble, reset = false }) =>
      lock(guildId, async () => {
        const sound = { ...settings.get(guildId).sound };
        if (reset) Object.assign(sound, { bass: FLAT.bass, treble: FLAT.treble });
        const clamp = (value) => Math.max(-TONE_LIMIT, Math.min(TONE_LIMIT, value));
        if (bass != null) sound.bass = clamp(bass);
        if (treble != null) sound.treble = clamp(treble);
        await saveSound(guildId, get(guildId), sound);
        return sound;
      }),

    /** Plays a queued song now. Songs that were ahead of it move to the end, so none are lost. */
    jump: (guildId, position) =>
      lock(guildId, async () => {
        const player = needTrack(guildId);
        const { tracks } = player.queue;
        tracks.push(...tracks.splice(0, indexOf(player, position)));
        return skipNow(player);
      }),

    /** Plays one recent addition straight away. */
    playAddition: (id) => {
      const entry = additions.get(id);
      if (!entry) throw new UserError("That button has expired. Use `/jump` instead.");
      return lock(entry.guildId, async () => {
        const player = needTrack(entry.guildId);
        const { tracks } = player.queue;
        const mine = new Set(entry.tracks);
        const chosen = tracks.filter((t) => mine.has(t));
        if (!chosen.length) throw new UserError('That is already playing or gone from the queue.');
        for (let i = tracks.length - 1; i >= 0; i--) if (mine.has(tracks[i])) tracks.splice(i, 1);
        tracks.unshift(...chosen);
        additions.delete(id);
        await skipNow(player);
        return chosen[0];
      });
    },
  };
}
