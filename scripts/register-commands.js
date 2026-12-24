import { commands } from '../src/commands/index.js';
import { assertConfig, config } from '../src/config/index.js';
import { syncCommands } from '../src/core/registrar.js';

assertConfig();
await syncCommands(config, commands);
