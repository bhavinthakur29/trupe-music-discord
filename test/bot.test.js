import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { ChannelType, Collection, CommandInteractionOptionResolver } from 'discord.js';
import { createApp } from '../src/app.js';
import { commands } from '../src/commands/index.js';
import { createSpotifyRepository } from '../src/repositories/spotifyRepository.js';
import { createSpotifyService } from '../src/services/spotifyService.js';
import { openDatabase } from '../src/db/database.js';
import { handleCommand } from '../src/interactions/commandRouter.js';
import { handleButton } from '../src/interactions/buttons.js';
import { panelView } from '../src/ui/panel.js';
import { formatTime, parseTime, titleOf } from '../src/ui/format.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const track = (name, info = {}) => ({
  encoded: name,
  info: { identifier: name, title: name, author: 'a', duration: 200_000, isSeekable: true, isStream: false, uri: 'https://x.test/a', ...info },
  pluginInfo: {},
});

function setup({ idleMs = 60_000, db = openDatabase(':memory:') } = {}) {
  const sent = [];
  const members = new Collection([['u', { user: { bot: false } }]]);
  const channel = (id) => ({ id, type: ChannelType.GuildVoice, joinable: true, members, isVoiceBased: () => true });
  const channels = new Collection([['v1', channel('v1')], ['v2', channel('v2')]]);
  const guild = { id: 'g', channels: { cache: channels }, shard: { send() {} }, members: {} };
  const client = Object.assign(new EventEmitter(), { guilds: { cache: new Collection([['g', guild]]) }, channels: { cache: channels }, ws: { ping: 20 } });
  const config = {
    clientId: '1', ownerId: 'owner', idleMs,
    nodes: [{ id: 'main', host: 'localhost', port: 1, authorization: 'x' }],
  };
  const app = createApp({ client, config, db });
  for (const node of app.manager.nodeManager.nodes.values()) {
    Object.defineProperty(node, 'connected', { get: () => true });
    node.sessionId = 's';
    node.info = { filters: ['timescale', 'equalizer'], sourceManagers: [] };
    node.updatePlayer = async (data) => sent.push(data.playerOptions);
    node.destroyPlayer = async () => {};
    node.search = async (query) => ({ loadType: 'search', tracks: [track(query.query)] });
  }
  const play = (query) => app.players.play({ guildId: 'g', channel: channel('v1'), textChannelId: 't', query, requester: { id: 'u', username: 'u' } });
  const end = (reason = 'finished') => {
    const player = app.players.get('g');
    return player.node.trackEnd(player, player.queue.current, { type: 'TrackEndEvent', reason });
  };
  const names = () => {
    const { current, tracks } = app.players.get('g').queue;
    return [current?.info.title ?? null, ...tracks.map((t) => t.info.title)];
  };
  return { app, db, guild, channel, sent, play, end, names };
}

function interaction({ guild, channel, options = [], voice = 'v1', manage = false, userId = 'u' }) {
  const log = [];
  const state = { deferred: false, replied: false, ephemeral: null };
  const record = (method) => async (payload) => {
    log.push([method, payload]);
    if (method === 'deferReply') Object.assign(state, { deferred: true, ephemeral: Boolean(payload?.flags) });
    if (method === 'deferUpdate') state.deferred = true;
    if (method === 'reply') state.replied = true;
    if (method === 'editReply') state.replied = true;
    return method === 'reply' ? { resource: { message: { id: 'm', channelId: 't' } } } : { id: 'm', channelId: 't' };
  };
  const fake = {
    guildId: 'g', channelId: 't', commandName: 'x', createdTimestamp: Date.now(),
    user: { id: userId, username: 'u' },
    member: { id: userId, guild, voice: voice ? { channelId: voice, channel: channel(voice) } : {}, permissions: { has: () => manage } },
    options: new CommandInteractionOptionResolver({}, options, {}),
    message: { id: 'panel', channelId: 't' },
    isChatInputCommand: () => true,
    log,
  };
  for (const key of Object.keys(state)) Object.defineProperty(fake, key, { get: () => state[key] });
  for (const method of ['reply', 'deferReply', 'deferUpdate', 'editReply', 'deleteReply', 'followUp', 'update']) fake[method] = record(method);
  return fake;
}

test('time formatting and parsing', () => {
  assert.equal(formatTime(5_000_000), '1:23:20');
  assert.equal(parseTime('1:30'), 90_000);
  assert.equal(parseTime('1:02:00'), 3_720_000);
  assert.throws(() => parseTime('1::30'));
});

test('a second song is queued, not restarted', async () => {
  const { play, names, app } = setup();
  const [a, b] = await Promise.all([play('A'), play('B')]);
  assert.deepEqual([a.startedNow, b.startedNow], [true, false]);
  assert.deepEqual(names(), ['A', 'B']);
  app.players.clearIdle('g');
});

test('moving channel keeps the queue', async () => {
  const { play, names, app, channel } = setup();
  await play('A');
  await app.players.join('g', channel('v2'), 't');
  assert.equal(app.players.get('g').voiceChannelId, 'v2');
  assert.deepEqual(names(), ['A']);
});

test('back keeps the current track', async () => {
  const { play, end, names, app } = setup();
  await play('A');
  await play('B');
  await end();
  await app.players.previous('g');
  assert.deepEqual(names(), ['A', 'B']);
});

test('skip and new playback are never left paused', async () => {
  const { play, app, sent, end } = setup();
  await play('A');
  await play('B');
  await app.players.pause('g');
  await app.players.skip('g');
  assert.equal(app.players.get('g').paused, false);
  await end('stopped');
  await end();
  await assert.rejects(app.players.pause('g'), /Nothing is playing/);
  sent.length = 0;
  await play('C');
  assert.equal(sent.at(-1).paused, false);
});

test('stop in 24/7 mode stays connected', async () => {
  const { play, app } = setup();
  await play('A');
  app.settings.set('g', { stayConnected: true });
  assert.deepEqual(await app.players.stop('g'), { left: false });
  assert.ok(app.players.get('g'));
});

test('empty join times out, 24/7 does not', async () => {
  const one = setup({ idleMs: 20 });
  await one.app.players.join('g', one.channel('v1'), 't');
  await sleep(80);
  assert.equal(one.app.players.get('g'), undefined);
  const two = setup({ idleMs: 20 });
  two.app.settings.set('g', { stayConnected: true });
  await two.app.players.join('g', two.channel('v1'), 't');
  await sleep(80);
  assert.ok(two.app.players.get('g'));
});

test('a manual disconnect is not undone', async () => {
  const { play, app } = setup();
  await play('A');
  app.settings.set('g', { stayConnected: true });
  await app.players.get('g').destroy('Disconnected');
  assert.equal(app.settings.get('g').voiceChannelId, null);
});

test('a restart restores the queue and position', async () => {
  const first = setup();
  await first.play('A');
  await first.play('B');
  first.app.players.get('g').lastPosition = 42_000;
  first.app.sessions.saveAll();
  const second = setup({ db: first.db });
  await second.app.sessions.restore();
  assert.deepEqual(second.names(), ['A', 'B']);
  assert.ok(second.sent.some((s) => s.position >= 42_000 && s.position < 43_000));
});

test('a node reconnect rebuilds playback', async () => {
  const { play, app, names } = setup();
  await play('A');
  await play('B');
  const node = app.manager.nodeManager.nodes.get('main');
  const ready = () => app.manager.nodeManager.emit('raw', node, { op: 'ready', resumed: false });
  ready();
  await sleep(50);
  app.manager.nodeManager.emit('disconnect', node);
  ready();
  await sleep(1300);
  assert.deepEqual(names(), ['A', 'B']);
});

test('refusals are private and happen before any "thinking" message', async () => {
  const { app, guild, channel } = setup();
  const fake = interaction({ guild, channel, voice: null, options: [{ name: 'query', type: 3, value: 'A' }] });
  await handleCommand(app, commands.get('play'), fake);
  assert.deepEqual(fake.log.map(([m]) => m), ['reply']);
  assert.equal(fake.log[0][1].flags, 64);
});

test('a failed search is replaced by a private error', async () => {
  const { app, guild, channel } = setup();
  for (const node of app.manager.nodeManager.nodes.values()) node.search = async () => ({ loadType: 'empty', tracks: [] });
  const fake = interaction({ guild, channel, options: [{ name: 'query', type: 3, value: 'A' }] });
  await handleCommand(app, commands.get('play'), fake);
  assert.deepEqual(fake.log.map(([m]) => m), ['deferReply', 'editReply', 'deleteReply', 'followUp']);
  assert.equal(fake.log.at(-1)[1].flags, 64);
});

test('listeners are protected and 24/7 needs a manager', async () => {
  const { app, guild, channel, play } = setup();
  await play('A');
  const outsider = interaction({ guild, channel, voice: 'v2' });
  await handleCommand(app, commands.get('leave'), outsider);
  assert.ok(app.players.get('g'));
  const member = interaction({ guild, channel });
  await handleCommand(app, commands.get('24x7'), member);
  assert.equal(app.settings.get('g').stayConnected, false);
  const admin = interaction({ guild, channel, manage: true });
  await handleCommand(app, commands.get('24x7'), admin);
  assert.equal(app.settings.get('g').stayConnected, true);
});

test('every command runs for someone in the channel', async () => {
  const values = { play: ['query', 3, 'Z'], seek: ['time', 3, '10'], volume: ['level', 4, 50], loop: ['mode', 3, 'queue'], filter: ['preset', 3, 'Rock'], playnext: ['query', 3, 'N'], remove: ['position', 4, 1], jump: ['position', 4, 2] };
  for (const [name, command] of commands) {
    const { app, guild, channel, play } = setup();
    await play('A');
    await play('B');
    await play('C');
    const [option, type, value] = values[name] ?? [];
    const options = name === 'playlist'
      ? [{ name: 'save', type: 1, options: [{ name: 'name', type: 3, value: 'mix' }] }]
      : name === 'move'
      ? [{ name: 'from', type: 4, value: 2 }, { name: 'to', type: 4, value: 1 }]
      : option ? [{ name: option, type, value }] : [];
    const fake = interaction({ guild, channel, manage: true, userId: 'owner', options });
    await handleCommand(app, command, fake);
    const errors = fake.log.filter(([m, p]) => m === 'followUp' || p?.embeds?.[0]?.data.color === 0xed4245);
    assert.deepEqual(errors, [], name);
  }
});

test('every panel button works', async () => {
  for (const action of ['pause', 'skip', 'previous', 'stop', 'loop', 'volDown', 'volUp', 'filterReset', 'refresh', 'queue']) {
    const { app, guild, channel, play, end } = setup();
    await play('A');
    await play('B');
    await play('C');
    await end();
    const fake = Object.assign(interaction({ guild, channel }), { customId: `music:${action}`, isChatInputCommand: () => false });
    await handleButton(app, fake);
    assert.ok(!fake.log.some(([m]) => m === 'followUp'), action);
  }
});

test('panel handles idle players and live streams', () => {
  const idle = panelView({ queue: { current: null, tracks: [], previous: [] }, repeatMode: 'off', volume: 100 });
  assert.match(idle.embeds[0].data.description, /Nothing is playing/);
  const live = panelView({ queue: { current: track('L', { isStream: true }), tracks: [], previous: [] }, repeatMode: 'off', volume: 100, position: 0 });
  assert.ok(JSON.stringify(live.embeds[0].data.fields).includes('LIVE'));
});

test('restore waits for the node to be ready', async () => {
  const first = setup();
  await first.play('A');
  first.app.sessions.saveAll();
  const second = setup({ db: first.db });
  const node = second.app.manager.nodeManager.nodes.get('main');
  node.sessionId = null;
  second.app.manager.nodeManager.emit('connect', node);
  await sleep(20);
  assert.equal(second.app.players.get('g'), undefined);
  second.app.manager.nodeManager.emit('raw', node, { op: 'ready' });
  node.sessionId = 's';
  await sleep(50);
  assert.deepEqual(second.names(), ['A']);
});

test('shutting down keeps the saved queue', async () => {
  const { play, app } = setup();
  await play('A');
  app.sessions.saveAll();
  await app.sessions.leaveAll();
  assert.equal(app.settings.get('g').voiceChannelId, 'v1');
});

for (const mode of ['off', 'track', 'queue']) {
  test(`a failing track is retried once, then dropped (loop ${mode})`, async () => {
    const { play, app, names } = setup();
    await play('A');
    await play('B');
    await app.players.setLoop('g', mode);
    const player = app.players.get('g');
    const notices = [];
    app.client.channels.cache.set('t', { send: async (m) => (notices.push(m), { delete: async () => {} }) });
    const fail = async () => {
      const current = player.queue.current;
      await player.node.trackError(player, current, { type: 'TrackExceptionEvent', exception: { message: 'boom' } });
      await player.node.trackEnd(player, player.queue.current, { type: 'TrackEndEvent', reason: 'loadFailed' });
    };
    await fail();
    assert.deepEqual(names(), ['A', 'B']);
    assert.equal(notices.length, 0);
    await fail();
    assert.deepEqual(names(), ['B']);
    assert.equal(notices.length, 1);
    assert.ok(app.players.get('g'));
  });
}

test('titles are tidied', () => {
  assert.equal(titleOf(track('TU (Official Music Video): TALWIINDER | JACKIE SHROFF | NEELAM | SANJOY')), 'TU: TALWIINDER | JACKIE SHROFF');
  assert.equal(titleOf(track('BOYFRIEND(MUSIC VIDEO) KARAN AUJLA| SUNANDA | IKKY')), 'BOYFRIEND KARAN AUJLA | SUNANDA');
  assert.equal(titleOf(track('Song (Remix)')), 'Song (Remix)');
});

const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const song = (name) => ({ item: { type: 'track', name, artists: [{ name: 'a' }], duration_ms: 200_000 } });

async function withSpotify(run) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url.includes('/api/token')) return json({ access_token: 't', expires_in: 3600 });
    if (url.includes('/playlists/other')) return json({}, 403);
    if (url.includes('fields=name')) return json({ name: 'Mine' });
    if (url.includes('offset=50')) return json({ items: [song('S3')], next: null });
    return json({ items: [song('S1'), song('S2')], next: 'https://api.spotify.com/v1/playlists/p/items?offset=50' });
  };
  const db = openDatabase(':memory:');
  db.prepare('INSERT INTO spotify_auth (id, refresh_token) VALUES (1, ?)').run('r');
  const bot = setup({ db });
  const spotify = createSpotifyService({ config: { spotify: { clientId: 'i', clientSecret: 's' } }, auth: createSpotifyRepository(db) });
  const app = createApp({ client: bot.app.client, config: { ...bot.app.config, spotify: { clientId: 'i', clientSecret: 's' } }, db });
  for (const node of app.manager.nodeManager.nodes.values()) {
    Object.assign(node, { sessionId: 's', info: { filters: [], sourceManagers: ['youtube'] }, updatePlayer: async () => {}, destroyPlayer: async () => {} });
    Object.defineProperty(node, 'connected', { get: () => true });
    node.search = async (q) => ({ loadType: 'search', tracks: [track(q.query)] });
  }
  try {
    await run({ app, db, bot, spotify });
  } finally {
    globalThis.fetch = real;
  }
}

const playlist = 'https://open.spotify.com/playlist/p?si=1';

test('spotify playlists queue every song and advance', () =>
  withSpotify(async ({ app, bot, db }) => {
    const channel = bot.channel('v1');
    const result = await app.players.play({ guildId: 'g', channel, textChannelId: 't', query: playlist, requester: { id: 'owner', username: 'o' } });
    assert.equal(result.added, 3);
    assert.equal(result.playlist, 'Mine');
    const player = app.players.get('g');
    assert.ok(player.queue.current.encoded);
    assert.deepEqual(player.queue.tracks.map((t) => t.info.title), ['S2', 'S3']);
    await player.node.trackEnd(player, player.queue.current, { type: 'TrackEndEvent', reason: 'finished' });
    assert.ok(player.queue.current.encoded);
    assert.equal(player.queue.current.info.title, 'S2 by a'); // the found video's title

    app.sessions.saveAll();
    const again = setup({ db });
    await again.app.sessions.restore();
    assert.deepEqual(again.names(), ['S2 by a', 'S3']);
    assert.equal(typeof again.app.players.get('g').queue.tracks[0].resolve, 'function');
  }));

test('other people’s spotify playlists are explained', () =>
  withSpotify(async ({ spotify }) => {
    await assert.rejects(spotify.load({ type: 'playlist', id: 'other' }, 500), /you created or collaborate/);
  }));

test('spotify links are for the owner only', async () => {
  const { app, guild, channel } = setup();
  const fake = interaction({ guild, channel, options: [{ name: 'query', type: 3, value: playlist }] });
  await handleCommand(app, commands.get('play'), fake);
  assert.match(fake.log[0][1].embeds[0].data.description, /only available to the bot owner/);
});

test('queue editing and play next', async () => {
  const { app, play, channel, names } = setup();
  for (const name of ['A', 'B', 'C', 'D']) await play(name);
  await app.players.move('g', 3, 1);
  assert.deepEqual(names(), ['A', 'D', 'B', 'C']);
  await app.players.remove('g', 2);
  assert.deepEqual(names(), ['A', 'D', 'C']);
  await assert.rejects(app.players.remove('g', 9), /from 1 to 2/);
  await app.players.play({ guildId: 'g', channel: channel('v1'), query: 'N', requester: { id: 'u' }, next: true });
  assert.deepEqual(names(), ['A', 'N', 'D', 'C']);
  assert.equal(await app.players.shuffle('g'), 3);
  assert.equal(await app.players.clear('g'), 3);
  assert.deepEqual(names(), ['A']);
});

test('vote skip needs a majority unless you are allowed to skip', async () => {
  const { app, play, guild } = setup();
  await play('A');
  await play('B');
  const members = guild.channels.cache.get('v1').members;
  for (const id of ['x', 'y']) members.set(id, { user: { bot: false } });
  const voter = (id, manage = false) => ({ id, permissions: { has: () => manage } });
  assert.deepEqual((await app.players.voteSkip('g', voter('x'))).votes, 1);
  assert.equal((await app.players.voteSkip('g', voter('x'))).votes, 1); // no double voting
  assert.equal((await app.players.voteSkip('g', voter('y'))).skipped.info.title, 'A');
});

const presenceSetup = (options) => {
  const bot = setup(options);
  const members = bot.guild.channels.cache.get('v1').members;
  return { ...bot, members, leaveAll: () => members.clear(), join: () => members.set('u', { user: { bot: false } }) };
};

test('empty channel pauses, resumes on return, then leaves', async () => {
  const bot = presenceSetup();
  bot.app.config.emptyLeaveMs = 50;
  await bot.play('A');
  bot.leaveAll();
  await bot.app.presence.check('g');
  assert.equal(bot.app.players.get('g').paused, true);
  bot.join();
  await bot.app.presence.check('g');
  assert.equal(bot.app.players.get('g').paused, false);
  await sleep(90);
  assert.ok(bot.app.players.get('g'));
  bot.leaveAll();
  await bot.app.presence.check('g');
  await sleep(90);
  assert.equal(bot.app.players.get('g'), undefined);
});

test('24/7 waits paused in an empty channel', async () => {
  const bot = presenceSetup();
  bot.app.config.emptyLeaveMs = 20;
  await bot.play('A');
  bot.app.settings.set('g', { stayConnected: true });
  bot.leaveAll();
  await bot.app.presence.check('g');
  await sleep(60);
  assert.equal(bot.app.players.get('g').paused, true);
  bot.app.sessions.saveAll();
  assert.equal(JSON.parse(bot.db.prepare('SELECT data FROM sessions').get().data).paused, false);
});

test('a pause chosen by a person is not undone', async () => {
  const bot = presenceSetup();
  await bot.play('A');
  await bot.app.players.pause('g');
  bot.leaveAll();
  await bot.app.presence.check('g');
  bot.join();
  await bot.app.presence.check('g');
  assert.equal(bot.app.players.get('g').paused, true);
  bot.app.presence.clear('g');
});

test('a DJ role limits who can take over', async () => {
  const { app, guild, channel, play, names } = setup();
  await play('A');
  await play('B');
  guild.channels.cache.get('v1').members.set('x', { user: { bot: false } });
  app.settings.set('g', { djRoleId: 'dj' });
  const run = async (name, options = [], extra = {}) => {
    const fake = interaction({ guild, channel, userId: 'x', options, ...extra });
    await handleCommand(app, commands.get(name), fake);
    return JSON.stringify(fake.log);
  };
  for (const name of ['stop', 'clear', 'shuffle']) assert.match(await run(name), /can do that/, name);
  assert.match(await run('remove', [{ name: 'position', type: 4, value: 1 }]), /can do that/);
  assert.deepEqual(names(), ['A', 'B']);
  const button = Object.assign(interaction({ guild, channel, userId: 'x' }), { customId: 'music:stop', isChatInputCommand: () => false });
  await handleButton(app, button);
  assert.ok(app.players.get('g'));
  await run('clear', [], { manage: true });
  assert.deepEqual(names(), ['A']);
});

test('the remove button takes back your own addition only', async () => {
  const { app, guild, channel, play, names } = setup();
  await play('A');
  const added = await play('B');
  await play('C');
  guild.channels.cache.get('v1').members.set('x', { user: { bot: false } });
  const press = async (userId) => {
    const fake = Object.assign(interaction({ guild, channel, userId }), { customId: `undo:${added.undoId}`, isChatInputCommand: () => false });
    await handleButton(app, fake);
    return JSON.stringify(fake.log);
  };
  assert.match(await press('x'), /person who added it/);
  assert.deepEqual(names(), ['A', 'B', 'C']);
  assert.match(await press('u'), /Removed from queue/);
  assert.deepEqual(names(), ['A', 'C']);
  assert.match(await press('u'), /any more/);
});

test('search suggestions wait for typing to stop', async () => {
  const { app } = setup();
  let searches = 0;
  for (const node of app.manager.nodeManager.nodes.values()) {
    node.search = async (q) => (searches++, { tracks: [track(q.query)] });
  }
  const user = { id: 'u' };
  const [early, final] = await Promise.all([app.search.suggest('tal', user), app.search.suggest('talwi', user)]);
  assert.deepEqual(early, []);
  assert.equal(final[0].value, 'https://x.test/a');
  await app.search.suggest('talwi', user);
  assert.equal(searches, 1);
  assert.deepEqual(await app.search.suggest('https://youtu.be/x', user), []);
});

test('playlists save, reload after a restart, and stay personal', async () => {
  const first = setup();
  await first.play('A');
  await first.play('B');
  assert.equal(first.app.playlists.save('g', 'u', '  Road  Trip ').count, 2);
  assert.equal(first.app.playlists.save('g', 'u', 'road trip').replaced, true);
  assert.equal(first.app.playlists.list('u').length, 1);

  const second = setup({ db: first.db });
  const { app, guild, channel } = second;
  const run = async (sub, userId = 'u') => {
    const options = [{ name: sub, type: 1, options: sub === 'list' ? [] : [{ name: 'name', type: 3, value: 'ROAD TRIP' }] }];
    const fake = interaction({ guild, channel, userId, options });
    await handleCommand(app, commands.get('playlist'), fake);
    return JSON.stringify(fake.log);
  };
  assert.match(await run('play', 'other'), /no playlist with that name/);
  await run('play');
  assert.deepEqual(second.names(), ['A', 'B']);
  assert.equal(app.players.get('g').queue.current.requester.id, 'u');
  await run('play');
  assert.deepEqual(second.names(), ['A', 'B', 'A', 'B']);
  assert.equal(app.playlists.suggest('u', 'road')[0].value, 'road trip');
  assert.match(await run('delete'), /Playlist deleted/);
  assert.match(await run('list'), /None yet/);
});

test('saved spotify names are still looked up when loaded', () =>
  withSpotify(async ({ app, bot }) => {
    const channel = bot.channel('v1');
    const requester = { id: 'owner', username: 'o' };
    await app.players.play({ guildId: 'g', channel, textChannelId: 't', query: playlist, requester });
    app.playlists.save('g', 'owner', 'spot');
    const loaded = app.playlists.load('owner', 'spot', requester);
    assert.equal(loaded.tracks.length, 3);
    assert.equal(typeof loaded.tracks[2].resolve, 'function');
  }));

test('slash command definitions are valid', () => {
  for (const command of commands.values()) command.data.toJSON();
});

const lastFilters = (sent) => sent.filter((o) => o.filters).at(-1).filters;

test('filters, bass and treble survive a restart and combine', async () => {
  const first = setup();
  await first.play('A');
  await first.app.players.filter('g', 'Rock');
  await first.app.players.filter('g', 'Nightcore');
  await first.app.players.setTone('g', { bass: -5 });
  const both = lastFilters(first.sent);
  assert.ok(both.timescale && both.equalizer.length === 15, 'one update carries everything');
  assert.ok(Math.abs(both.equalizer[0].gain - 0.1) < 1e-9, 'Rock 0.3 with bass -5');

  const second = setup({ db: first.db });
  await second.app.players.join('g', second.channel('v1'), 't');
  assert.deepEqual(lastFilters(second.sent), both);
  assert.deepEqual(second.app.players.activeFilters('g'), ['Nightcore', 'Equalizer: Rock']);
  await second.app.players.filter('g', 'off');
  assert.equal(lastFilters(second.sent).timescale, undefined);
  assert.equal(second.app.players.sound('g').bass, -5, 'filter reset leaves bass alone');
  await second.app.players.setTone('g', { reset: true });
  assert.equal(lastFilters(second.sent).equalizer, undefined);
  second.app.players.clearIdle('g');
});

test('only DJs and managers change bass and treble', async () => {
  const { app, guild, channel, play } = setup();
  await play('A');
  const set = async (extra) => {
    const options = [{ name: 'bass', type: 4, value: -3 }];
    await handleCommand(app, commands.get('equalizer'), interaction({ guild, channel, options, ...extra }));
    return app.players.sound('g').bass;
  };
  assert.equal(await set({}), 0);
  assert.equal(await set({ manage: true }), -3);
});

test('play now and jump cut in without losing songs', async () => {
  const { app, guild, channel, play, end, names } = setup();
  await play('A');
  await play('B');
  const added = await play('C');
  app.players.get('g').queue.current.requester = { id: 'u' }; // the search stub doesn't set it
  guild.channels.cache.get('v1').members.set('x', { user: { bot: false } });
  const stranger = interaction({ guild, channel, userId: 'x', options: [{ name: 'position', type: 4, value: 1 }] });
  await handleCommand(app, commands.get('jump'), stranger);
  assert.match(JSON.stringify(stranger.log), /Others are listening/);

  const button = Object.assign(interaction({ guild, channel }), { customId: `playnow:${added.undoId}`, isChatInputCommand: () => false });
  await handleButton(app, button);
  await end('stopped');
  assert.deepEqual(names(), ['C', 'B']);

  await play('D');
  await app.players.jump('g', 2);
  await end('stopped');
  assert.deepEqual(names(), ['D', 'B']);
});

test('a song that fails just after resuming gets its retry', async () => {
  const first = setup();
  await first.play('A');
  first.app.players.get('g').lastPosition = 90_000;
  first.app.sessions.saveAll();
  const second = setup({ db: first.db });
  await second.app.sessions.restore();
  const player = second.app.players.get('g');
  const current = player.queue.current;
  player.lastPosition = 90_000;
  player.lastPositionChange = Date.now();
  await player.node.trackError(player, current, { type: 'TrackExceptionEvent', exception: { message: 'boom' } });
  await player.node.trackEnd(player, player.queue.current, { type: 'TrackEndEvent', reason: 'loadFailed' });
  assert.deepEqual(second.names(), ['A']);
});

test('settings overview reflects what is set, with or without a player', async () => {
  const { app, guild, channel, play } = setup();
  const show = async () => {
    const fake = interaction({ guild, channel, voice: null });
    await handleCommand(app, commands.get('settings'), fake);
    assert.equal(fake.log[0][1].flags, 64);
    return fake.log[0][1].embeds[0].data.description;
  };
  assert.match(await show(), /Volume\*\* · 100%[\s\S]*Not connected/);
  await play('A');
  await app.players.setTone('g', { bass: -3 });
  await app.players.setVolume('g', 70);
  app.settings.set('g', { djRoleId: 'dj', stayConnected: true });
  const text = await show();
  for (const part of ['On', '<@&dj>', '70%', 'bass -3, treble 0', '<#v1>', 'Playing, 0 waiting']) assert.ok(text.includes(part), part);
});
