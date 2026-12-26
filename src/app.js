import { createSettingsRepository } from './repositories/settingsRepository.js';
import { createSpotifyRepository } from './repositories/spotifyRepository.js';
import { createSpotifyService } from './services/spotifyService.js';
import { createSessionRepository } from './repositories/sessionRepository.js';
import { createManager } from './lavalink/createManager.js';
import { createPlayerService } from './services/playerService.js';
import { createSessionService } from './services/sessionService.js';
import { createPanelService } from './services/panelService.js';
import { createPlaylistRepository } from './repositories/playlistRepository.js';
import { createPlaylistService } from './services/playlistService.js';
import { createSearchService } from './services/searchService.js';
import { createPresenceService } from './services/presenceService.js';
import { bindLifecycle } from './services/lifecycle.js';

/** Wires the layers together. Tests build the same app with a fake client. */
export function createApp({ client, config, db }) {
  const settings = createSettingsRepository(db);
  const manager = createManager(client, config);
  const spotify = createSpotifyService({ config, auth: createSpotifyRepository(db), fetch: (...args) => globalThis.fetch(...args) });
  const players = createPlayerService({ client, manager, settings, config, spotify });
  const sessions = createSessionService({ client, manager, settings, sessions: createSessionRepository(db), players });
  const panel = createPanelService({ client, settings, players });
  const presence = createPresenceService({ client, settings, players, panel, config });
  const search = createSearchService({ manager });
  const playlists = createPlaylistService({ repository: createPlaylistRepository(db), manager, players });
  const app = { client, config, settings, manager, players, sessions, panel, presence, search, playlists };
  bindLifecycle(app);
  return app;
}
