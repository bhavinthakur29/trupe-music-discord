import { InteractionContextType } from 'discord.js';
import playback from './playback.js';
import settings from './settings.js';
import voice from './voice.js';
import info from './info.js';
import owner from './owner.js';

export const commands = new Map(
  [...playback, ...settings, ...voice, ...info, ...owner].map((command) => {
    command.data.setContexts(InteractionContextType.Guild);
    return [command.data.name, command];
  })
);
