export function createSpotifyRepository(db) {
  const select = db.prepare('SELECT refresh_token FROM spotify_auth WHERE id = 1');
  const upsert = db.prepare(
    'INSERT INTO spotify_auth (id, refresh_token) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET refresh_token = excluded.refresh_token'
  );
  return {
    get: () => select.get()?.refresh_token ?? null,
    set: (token) => upsert.run(token),
  };
}
