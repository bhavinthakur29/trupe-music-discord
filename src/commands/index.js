import { InteractionContextType } from 'discord.js';
import playback from './playback.js';
import playlists from './playlists.js';
import queue from './queue.js';
import settings from './settings.js';
import voice from './voice.js';
import info from './info.js';
import owner from './owner.js';

export const commands = new Map(
  [...playback, ...queue, ...playlists, ...settings, ...voice, ...info, ...owner].map((command) => {
    command.data.setContexts(InteractionContextType.Guild);
    return [command.data.name, command];
  })
);
