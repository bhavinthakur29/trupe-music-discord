import { SlashCommandBuilder } from 'discord.js';
import { isManager, requireDj, requireSameChannel, requireSoundAccess } from '../services/permissions.js';
import { UserError } from '../core/errors.js';
import { card } from '../ui/embeds.js';
import { TONE_LIMIT, describeSound } from '../services/sound.js';

const command = (name, description) => new SlashCommandBuilder().setName(name).setDescription(description);
const inChannel = ({ app, member, guildId }) => requireSameChannel(member, app.players.get(guildId));

const FILTERS = [
  ['Show active filters', 'status'],
  ['Off (reset all)', 'off'],
  ['Bass: low', 'BassboostLow'],
  ['Bass: medium', 'BassboostMedium'],
  ['Bass: high', 'BassboostHigh'],
  ['Bass: earrape', 'BassboostEarrape'],
  ['Better music', 'BetterMusic'],
  ['Rock', 'Rock'],
  ['Classic', 'Classic'],
  ['Pop', 'Pop'],
  ['Electronic', 'Electronic'],
  ['Full sound', 'FullSound'],
  ['Gaming', 'Gaming'],
  ['Nightcore (on/off)', 'Nightcore'],
  ['Vaporwave (on/off)', 'Vaporwave'],
];

const volume = {
  data: command('volume', 'Get or set the volume').addIntegerOption((o) =>
    o.setName('level').setDescription('0 to 100').setMinValue(0).setMaxValue(100)
  ),
  private: (interaction) => interaction.options.getInteger('level') === null,
  defer: true,
  check: inChannel,
  async run({ app, interaction, guildId }) {
    const level = interaction.options.getInteger('level');
    if (level === null) return card('Volume', `Current volume: **${app.players.need(guildId).volume}%**.`);
    const result = await app.players.setVolume(guildId, level);
    app.panel.refresh(guildId);
    return card('Volume', `Volume set to **${result}%**.`);
  },
};

const loop = {
  data: command('loop', 'Set the loop mode').addStringOption((o) =>
    o
      .setName('mode')
      .setDescription('Loop mode')
      .setRequired(true)
      .addChoices({ name: 'Off', value: 'off' }, { name: 'Current track', value: 'track' }, { name: 'Queue', value: 'queue' })
  ),
  defer: true,
  check: inChannel,
  async run({ app, interaction, guildId }) {
    const mode = await app.players.setLoop(guildId, interaction.options.getString('mode', true));
    app.panel.refresh(guildId);
    return card('Loop', `Loop set to **${mode}**.`);
  },
};

const filter = {
  data: command('filter', 'Apply an audio filter or show active ones').addStringOption((o) =>
    o
      .setName('preset')
      .setDescription('Filter')
      .setRequired(true)
      .addChoices(...FILTERS.map(([name, value]) => ({ name, value })))
  ),
  private: (interaction) => interaction.options.getString('preset') === 'status',
  defer: true,
  check(ctx) {
    inChannel(ctx);
    if (ctx.interaction.options.getString('preset') !== 'status') requireDj(ctx.app, ctx.member, ctx.guildId);
  },
  async run({ app, interaction, guildId }) {
    const preset = interaction.options.getString('preset', true);
    const active = preset === 'status' ? app.players.activeFilters(guildId) : await app.players.filter(guildId, preset);
    return card('Filters', active.length ? `Active: **${active.join(', ')}**` : 'No filters are active.');
  },
};

const stay = {
  data: command('24x7', 'Keep the bot in voice when idle and after restarts').addBooleanOption((o) =>
    o.setName('enable').setDescription('Leave empty to toggle')
  ),
  check({ app, member, guildId }) {
    if (!isManager(member)) throw new UserError('You need the **Manage Server** permission to change 24/7 mode.');
  },
  async run({ app, interaction, guildId }) {
    const next = interaction.options.getBoolean('enable') ?? !app.settings.get(guildId).stayConnected;
    const player = app.players.get(guildId);
    if (next && !player) throw new UserError('Use `/join` first, so I know which channel to stay in.');
    app.settings.set(guildId, next ? { stayConnected: true, voiceChannelId: player.voiceChannelId } : { stayConnected: false });
    if (next) app.players.clearIdle(guildId);
    else if (player && !player.queue.current) app.players.armIdle(guildId);
    return card('24/7 mode', next ? "**On.** I'll stay till I am called from the heavens :cloud:" : '**Off.**');
  },
};

const dj = {
  data: command('dj', 'Show or set the DJ role')
    .addRoleOption((o) => o.setName('role').setDescription('Role allowed to control the queue'))
    .addBooleanOption((o) => o.setName('off').setDescription('Remove the DJ role')),
  private: () => true,
  check({ interaction, member }) {
    const changing = interaction.options.getRole('role') || interaction.options.getBoolean('off');
    if (changing && !isManager(member)) throw new UserError('You need the **Manage Server** permission to change the DJ role.');
  },
  async run({ app, interaction, guildId }) {
    const role = interaction.options.getRole('role');
    if (interaction.options.getBoolean('off')) app.settings.set(guildId, { djRoleId: null });
    else if (role) app.settings.set(guildId, { djRoleId: role.id });
    const current = app.settings.get(guildId).djRoleId;
    return card(
      'DJ role',
      current
        ? `<@&${current}> controls stop, seek, previous and the queue order. Others vote to skip.`
        : 'No DJ role. Everyone in the channel can control the queue.'
    );
  },
};

const tone = (name, description) => (o) =>
  o.setName(name).setDescription(description).setMinValue(-TONE_LIMIT).setMaxValue(TONE_LIMIT);

const changes = (interaction) => ({
  bass: interaction.options.getInteger('bass'),
  treble: interaction.options.getInteger('treble'),
  reset: Boolean(interaction.options.getBoolean('reset')),
});

const isChange = ({ bass, treble, reset }) => bass != null || treble != null || reset;
const signed = (value) => (value > 0 ? `+${value}` : String(value));

const equalizer = {
  data: command('equalizer', 'Show or set bass and treble for this server')
    .addIntegerOption(tone('bass', '-5 (less) to 5 (more), 0 is normal'))
    .addIntegerOption(tone('treble', '-5 (less) to 5 (more), 0 is normal'))
    .addBooleanOption((o) => o.setName('reset').setDescription('Put both back to normal')),
  private: (interaction) => !isChange(changes(interaction)),
  defer: true,
  check({ app, interaction, member, guildId }) {
    if (!isChange(changes(interaction))) return;
    requireSoundAccess(app, member, guildId);
    const player = app.players.get(guildId);
    if (player) requireSameChannel(member, player);
  },
  async run({ app, interaction, guildId }) {
    const wanted = changes(interaction);
    const sound = isChange(wanted) ? await app.players.setTone(guildId, wanted) : app.players.sound(guildId);
    return card('Equalizer', `Bass **${signed(sound.bass)}** · Treble **${signed(sound.treble)}**`);
  },
};

const LOOP_NAMES = { off: 'Off', track: 'Current track', queue: 'Queue' };

/** One private overview, so nobody has to try each command to see what's set. */
const overview = {
  data: command('settings', 'Show how the bot is set up in this server'),
  private: () => true,
  async run({ app, guildId }) {
    const saved = app.settings.get(guildId);
    const player = app.players.get(guildId);
    const { sound } = saved;
    const lines = [
      `**24/7 mode** · ${saved.stayConnected ? 'On' : 'Off'}`,
      `**DJ role** · ${saved.djRoleId ? `<@&${saved.djRoleId}>` : 'None'}`,
      `**Volume** · ${player?.volume ?? saved.volume}%`,
      `**Loop** · ${LOOP_NAMES[player?.repeatMode ?? saved.loop]}`,
      `**Filters** · ${describeSound(sound).join(', ') || 'None'}`,
      `**Equalizer** · bass ${signed(sound.bass)}, treble ${signed(sound.treble)}`,
      `**Voice channel** · ${player ? `<#${player.voiceChannelId}>` : 'Not connected'}`,
    ];
    if (player?.queue.current) {
      lines.push(`**Now** · ${player.paused ? 'Paused' : 'Playing'}, ${player.queue.tracks.length} waiting`);
    }
    return card('Server settings', lines.join('\n'));
  },
};

export default [volume, loop, filter, equalizer, stay, dj, overview];
