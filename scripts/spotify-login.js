import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { config } from '../src/config/index.js';
import { openDatabase } from '../src/db/database.js';
import { createSpotifyRepository } from '../src/repositories/spotifyRepository.js';
import { createSpotifyService } from '../src/services/spotifyService.js';

if (!config.spotify.clientId || !config.spotify.clientSecret) {
  console.error('Set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in .env first.');
  process.exit(1);
}

const db = openDatabase(config.dbPath);
const spotify = createSpotifyService({ config, auth: createSpotifyRepository(db) });
const state = randomBytes(12).toString('hex');

console.log(`\n1. Open this in your browser and approve:\n\n${spotify.authorizeUrl(state)}\n`);
console.log('2. The browser will then fail to load a 127.0.0.1 page. That is expected.\n');
const input = createInterface({ input: process.stdin, output: process.stdout });
const pasted = await input.question('3. Paste the full address of that page here: ');
input.close();

let url;
try {
  url = new URL(pasted.trim());
} catch {
  console.error("That isn't a full address. Run the script again.");
  process.exit(1);
}
if (url.searchParams.get('state') !== state || !url.searchParams.get('code')) {
  console.error('That address is from a different or cancelled sign-in. Run the script again.');
  process.exit(1);
}
await spotify.exchangeCode(url.searchParams.get('code'));
db.close();
console.log('Spotify connected.');
