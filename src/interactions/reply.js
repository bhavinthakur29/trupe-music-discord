import { MessageFlags } from 'discord.js';
import { UserError } from '../core/errors.js';
import { log } from '../core/logger.js';
import { errorEmbed } from '../ui/embeds.js';

export const PRIVATE = MessageFlags.Ephemeral;

/** Errors are only ever visible to the person who caused them. */
export async function replyError(interaction, err) {
  if (!(err instanceof UserError)) log.error('Interaction', interaction.commandName ?? interaction.customId, err);
  const text = err instanceof UserError ? err.message : 'Something went wrong. Please try again.';
  const payload = { embeds: [errorEmbed(text)], flags: PRIVATE };
  try {
    if (!interaction.deferred && !interaction.replied) return await interaction.reply(payload);
    // A public "thinking…" message can't be made private, so replace it.
    if (interaction.isChatInputCommand() && !interaction.replied && !interaction.ephemeral) {
      await interaction.editReply({ embeds: [errorEmbed(text)] });
      await interaction.deleteReply();
    }
    await interaction.followUp(payload);
  } catch (sendError) {
    log.warn('Interaction', `Could not send error: ${sendError.message}`);
  }
}
