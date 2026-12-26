/** Discord drops the request after 3 seconds, so a late or failed answer is ignored. */
export async function handleAutocomplete(app, interaction) {
  const typed = interaction.options.getFocused();
  const choices =
    interaction.commandName === 'playlist'
      ? app.playlists.suggest(interaction.user.id, typed)
      : await app.search.suggest(typed, interaction.user);
  await interaction.respond(choices).catch(() => {});
}
