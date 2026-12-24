import { PRIVATE, replyError } from './reply.js';

/** Order matters: check (instant, private refusal), then defer, then do the work. */
export async function handleCommand(app, command, interaction) {
  const ctx = { app, interaction, guildId: interaction.guildId, member: interaction.member, user: interaction.user };
  try {
    command.check?.(ctx);
    const flags = command.private?.(interaction) ? PRIVATE : undefined;
    if (command.defer) await interaction.deferReply({ flags });
    const { onSent, ...payload } = await command.run(ctx);
    let message;
    if (command.defer) message = await interaction.editReply(payload);
    else message = (await interaction.reply({ ...payload, flags, withResponse: true })).resource.message;
    onSent?.(message);
  } catch (err) {
    await replyError(interaction, err);
  }
}
