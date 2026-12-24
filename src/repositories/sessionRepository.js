export function createSessionRepository(db) {
  const upsert = db.prepare(
    `INSERT INTO sessions (guild_id, data, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (guild_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`
  );
  const remove = db.prepare('DELETE FROM sessions WHERE guild_id = ?');
  const all = db.prepare('SELECT * FROM sessions');

  return {
    save: (guildId, data) => upsert.run(guildId, JSON.stringify(data), Date.now()),
    delete: (guildId) => remove.run(guildId),
    all: () =>
      all.all().flatMap((row) => {
        try {
          return [{ guildId: row.guild_id, updatedAt: row.updated_at, ...JSON.parse(row.data) }];
        } catch {
          remove.run(row.guild_id);
          return [];
        }
      }),
  };
}
