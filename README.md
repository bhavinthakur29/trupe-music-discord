# Trupe music bot

Discord.js v14 + Lavalink + SQLite (built into Bun, no database server).

Requires Bun 1.4 or later and Lavalink 4.2.0 or later.

## Run

    cp .env.example .env    # then fill it in
    bun install
    bun run test
    bun start

## Layout

    src/commands/      slash command definitions (input and replies)
    src/interactions/  command and button routing, private errors
    src/events/        Discord events
    src/services/      playback, sessions, panel, permissions, lifecycle
    src/lavalink/      Lavalink setup
    src/repositories/  the only code that runs SQL
    src/db/            database and migrations
    src/ui/            embeds, panel, time formatting
    src/core/          logger, errors, per-server lock, command registration
    src/config/        environment settings

Commands and buttons call services. Services call Lavalink and repositories.

## Data

`data/trupe.db` holds server settings and the current queues. An old
`data/guildSettings.json` is imported once, on the first start.

`bun run backup` writes a dated copy to `backups/` and keeps seven.

## Changing the database

Add a new SQL string to the end of `MIGRATIONS` in `src/db/database.js`.
