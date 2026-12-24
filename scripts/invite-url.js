import { OAuth2Scopes, PermissionFlagsBits as P } from 'discord.js';
import { config } from '../src/config/index.js';

if (!config.clientId) {
  console.error('CLIENT_ID is not set in .env');
  process.exit(1);
}

const permissions = [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory, P.Connect, P.Speak].reduce((a, b) => a | b);
const scope = [OAuth2Scopes.Bot, OAuth2Scopes.ApplicationsCommands].join('%20');
console.log(`https://discord.com/oauth2/authorize?client_id=${config.clientId}&permissions=${permissions}&scope=${scope}`);
