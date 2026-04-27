import { REST, Routes } from 'discord.js';

function normalizeCommands(commands) {
    if (!commands) return [];
    if (commands instanceof Map) return [...commands.values()];
    if (Array.isArray(commands)) return commands;
    return [...commands];
}

/**
 * Register all slash commands globally for the application.
 *
 * @param {object} options
 * @param {string} options.token Discord bot token.
 * @param {string} options.applicationId Discord application/client id.
 * @param {Map|Array|Iterable} options.commands Loaded command modules.
 * @param {Console} [options.logger=console] Logger used for status messages.
 */
export async function syncGlobalSlashCommands({ token, applicationId, commands, logger = console }) {
    const commandModules = normalizeCommands(commands);
    const body = commandModules.map((command) => command?.data?.toJSON?.()).filter(Boolean);

    if (!token) {
        throw new Error('Missing Discord token for slash command registration.');
    }

    if (!applicationId) {
        throw new Error('Missing Discord application id for slash command registration.');
    }

    if (!body.length) {
        logger.warn('[Commands] No slash commands to register.');
        return;
    }

    const names = body.map((command) => command.name).sort().join(', ');
    const rest = new REST({ version: '10' }).setToken(token);

    await rest.put(Routes.applicationCommands(applicationId), { body });
    logger.log(`[Commands] Registered ${body.length} global slash command(s): ${names}`);
}