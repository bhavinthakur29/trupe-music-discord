import { existsSync, readFileSync } from 'node:fs';
import { log } from '../core/logger.js';
import { FLAT } from '../services/sound.js';

const COLUMNS = {
  volume: 'volume',
  loop: 'loop',
  stayConnected: 'stay_connected',
  voiceChannelId: 'voice_channel_id',
  panelChannelId: 'panel_channel_id',
  panelMessageId: 'panel_message_id',
  djRoleId: 'dj_role_id',
  sound: 'sound',
};

const parseSound = (text) => {
  try {
    return { ...FLAT, ...JSON.parse(text ?? '{}') };
  } catch {
    return { ...FLAT };
  }
};

const toSettings = (row) => ({
  guildId: row.guild_id,
  volume: row.volume ?? 100,
  loop: row.loop,
  stayConnected: Boolean(row.stay_connected),
  voiceChannelId: row.voice_channel_id,
  panelChannelId: row.panel_channel_id,
  panelMessageId: row.panel_message_id,
  djRoleId: row.dj_role_id ?? null,
  sound: parseSound(row.sound),
});

export function createSettingsRepository(db) {
  const select = db.prepare('SELECT * FROM guild_settings WHERE guild_id = ?');
  const insert = db.prepare('INSERT OR IGNORE INTO guild_settings (guild_id) VALUES (?)');
  const stayed = db.prepare('SELECT * FROM guild_settings WHERE stay_connected = 1 AND voice_channel_id IS NOT NULL');

  const repo = {
    get(guildId) {
      const row = select.get(guildId);
      return row ? toSettings(row) : toSettings({ guild_id: guildId, loop: 'off' });
    },
    set(guildId, updates) {
      const keys = Object.keys(updates).filter((key) => COLUMNS[key]);
      if (!guildId || !keys.length) return;
      insert.run(guildId);
      const assignments = keys.map((key) => `${COLUMNS[key]} = ?`).join(', ');
      const values = keys.map((key) => {
        const value = updates[key] ?? null;
        if (typeof value === 'boolean') return Number(value);
        return value && typeof value === 'object' ? JSON.stringify(value) : value;
      });
      db.prepare(`UPDATE guild_settings SET ${assignments} WHERE guild_id = ?`).run(...values, guildId);
    },
    listStayConnected: () => stayed.all().map(toSettings),
    /** One-time import of the old JSON file, only while the table is empty. */
    importLegacy(path) {
      if (!existsSync(path) || db.prepare('SELECT 1 FROM guild_settings LIMIT 1').get()) return 0;
      try {
        const entries = Object.entries(JSON.parse(readFileSync(path, 'utf8')));
        for (const [guildId, saved] of entries) {
          repo.set(guildId, {
            volume: saved.volume ?? null,
            loop: ['off', 'track', 'queue'].includes(saved.loop) ? saved.loop : 'off',
            stayConnected: Boolean(saved.stayConnected),
            voiceChannelId: saved.voiceChannelId ?? null,
          });
        }
        return entries.length;
      } catch (err) {
        log.warn('Settings', `Could not import ${path}: ${err.message}`);
        return 0;
      }
    },
  };
  return repo;
}
