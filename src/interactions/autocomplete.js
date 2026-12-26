/** Discord drops the request after 3 seconds, so a late or failed answer is ignored. */
export async function handleAutocomplete(app, interaction) {
  const choices = await app.search.suggest(interaction.options.getFocused(), interaction.user);
  await interaction.respond(choices).catch(() => {});
}
