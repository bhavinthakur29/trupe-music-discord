import { UserError } from '../core/errors.js';
import { log } from '../core/logger.js';

const API = 'https://api.spotify.com/v1';
const ACCOUNTS = 'https://accounts.spotify.com';
export const SCOPES = 'playlist-read-private playlist-read-collaborative';

/** Recognises Spotify links and URIs. */
export function parseSpotify(input) {
  if (/^https?:\/\/spotify\.link\//i.test(input)) return { type: 'short' };
  const match =
    /^https?:\/\/open\.spotify\.com\/(?:intl-[\w-]+\/)?(track|album|playlist)\/([A-Za-z0-9]+)/i.exec(input) ??
    /^spotify:(track|album|playlist):([A-Za-z0-9]+)$/i.exec(input);
  return match ? { type: match[1].toLowerCase(), id: match[2] } : null;
}

const toSong = (track) =>
  track?.name && track.type !== 'episode'
    ? { title: track.name, author: track.artists?.[0]?.name ?? '', duration: track.duration_ms ?? 0 }
    : null;

/** Reads the owner's playlists and albums. Only names are taken; audio comes from elsewhere. */
export function createSpotifyService({ config, auth, fetch = globalThis.fetch }) {
  const { clientId, clientSecret } = config.spotify ?? {};
  let access = null;

  async function requestToken(body) {
    const response = await fetch(`${ACCOUNTS}/api/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(body).toString(),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      log.warn('Spotify', `Sign-in failed: ${data.error ?? response.status}`);
      throw new UserError('Spotify sign-in failed. Run `bun scripts/spotify-login.js` again.');
    }
    if (data.refresh_token) auth.set(data.refresh_token);
    access = { token: data.access_token, expires: Date.now() + (data.expires_in - 60) * 1000 };
    return access.token;
  }

  async function accessToken() {
    if (access && Date.now() < access.expires) return access.token;
    const refreshToken = auth.get();
    if (!clientId || !clientSecret || !refreshToken) {
      throw new UserError('Spotify is not connected yet. Run `bun scripts/spotify-login.js` on the server.');
    }
    return requestToken({ grant_type: 'refresh_token', refresh_token: refreshToken });
  }

  async function get(url, retry = true) {
    const response = await fetch(url.startsWith('http') ? url : `${API}${url}`, {
      headers: { Authorization: `Bearer ${await accessToken()}` },
    });
    if (response.ok) return response.json();
    if (response.status === 401 && retry) {
      access = null;
      return get(url, false);
    }
    log.warn('Spotify', `Request failed with ${response.status}`);
    if (response.status === 403 || response.status === 404) {
      throw new UserError('Spotify only shares playlists you created or collaborate on. Copy the songs into your own playlist.');
    }
    if (response.status === 429) throw new UserError('Spotify is rate limiting me. Try again in a minute.');
    throw new UserError("Spotify didn't respond properly. Try again.");
  }

  /** Follows `next` links until the list ends or reaches `max` songs. */
  async function collect(page, pick, max) {
    const songs = [];
    while (page) {
      songs.push(...(page.items ?? []).map(pick).filter(Boolean));
      if (songs.length >= max || !page.next) break;
      page = await get(page.next);
    }
    return songs.slice(0, max);
  }

  return {
    async load({ type, id }, max) {
      if (type === 'album') {
        const album = await get(`/albums/${id}`);
        return { name: album.name, songs: await collect(album.tracks, toSong, max) };
      }
      const { name } = await get(`/playlists/${id}?fields=name`);
      const first = await get(`/playlists/${id}/items?limit=50`);
      return { name, songs: await collect(first, (entry) => toSong(entry.item ?? entry.track), max) };
    },

    authorizeUrl: (state) =>
      `${ACCOUNTS}/authorize?${new URLSearchParams({
        response_type: 'code',
        client_id: clientId,
        scope: SCOPES,
        redirect_uri: config.spotify.redirectUri,
        state,
      })}`,

    exchangeCode: (code) =>
      requestToken({ grant_type: 'authorization_code', code, redirect_uri: config.spotify.redirectUri }),
  };
}
