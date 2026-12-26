export function createPlaylistRepository(db) {
  const one = db.prepare('SELECT name, tracks FROM playlists WHERE user_id = ? AND name_key = ?');
  const all = db.prepare(
    'SELECT name, json_array_length(tracks) AS count FROM playlists WHERE user_id = ? ORDER BY updated_at DESC'
  );
  const upsert = db.prepare(
    `INSERT INTO playlists (user_id, name_key, name, tracks, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (user_id, name_key) DO UPDATE SET name = excluded.name, tracks = excluded.tracks, updated_at = excluded.updated_at`
  );
  const remove = db.prepare('DELETE FROM playlists WHERE user_id = ? AND name_key = ?');
  const key = (name) => name.toLowerCase();

  return {
    get(userId, name) {
      const row = one.get(userId, key(name));
      return row ? { name: row.name, tracks: JSON.parse(row.tracks) } : null;
    },
    list: (userId) => all.all(userId),
    save: (userId, name, tracks) => upsert.run(userId, key(name), name, JSON.stringify(tracks), Date.now()),
    delete: (userId, name) => remove.run(userId, key(name)).changes > 0,
  };
}
