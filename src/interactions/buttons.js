import { djOnly, isDj, requireCutIn, requireDj, requireSameChannel } from '../services/permissions.js';
import { UserError } from '../core/errors.js';
import { card, queueView, titleOf } from '../ui/embeds.js';
import { PRIVATE, replyError } from './reply.js';

const ACTIONS = {
  pause: (players, guildId) => players.togglePause(guildId),
  skip: (players, guildId, member) => players.voteSkip(guildId, member),
  previous: (players, guildId) => players.previous(guildId),
  stop: (players, guildId) => players.stop(guildId),
  loop: (players, guildId) => players.cycleLoop(guildId),
  volDown: (players, guildId) => players.changeVolume(guildId, -10),
  volUp: (players, guildId) => players.changeVolume(guildId, 10),
  filterReset: (players, guildId) => players.filter(guildId, 'off'),
  refresh: async () => {},
};

export async function handleButton(app, interaction) {
  const { guildId, member, customId } = interaction;
  const [scope, value] = customId.split(':');
  try {
    if (scope === 'queue') {
      return await interaction.update(queueView(app.players.get(guildId), Number(value)));
    }
    if (scope === 'undo') return await undo(app, interaction, value);
    if (scope === 'playnow') return await playNow(app, interaction, value);
    if (scope !== 'music') return;
    if (value === 'queue') {
      return await interaction.reply({ ...queueView(app.players.get(guildId)), flags: PRIVATE });
    }
    const action = ACTIONS[value];
    if (!action) return;
    if (value !== 'refresh') requireSameChannel(member, app.players.get(guildId));
    if (['stop', 'previous', 'filterReset'].includes(value)) requireDj(app, member, guildId);
    await interaction.deferUpdate();
    const result = await action(app.players, guildId, member);
    app.panel.adopt(guildId, interaction.message);
    if (result?.voted) {
      await interaction.followUp(card('Vote to skip', `<@${member.id}> voted: **${result.votes} of ${result.needed}**.`));
      return;
    }
    // Skip and Back redraw when the new track starts; everything else redraws now.
    if (value !== 'skip' && value !== 'previous') await interaction.editReply(app.panel.view(guildId));
    // Stop may have removed the player before this panel was adopted.
    if (value === 'stop') await app.panel.close(guildId);
  } catch (err) {
    await replyError(interaction, err);
  }
}

/** The buttons under "Added to queue" are for whoever added it, or a DJ. */
function requireOwnAddition(app, interaction, id) {
  const { guildId, member } = interaction;
  requireSameChannel(member, app.players.get(guildId));
  const entry = app.players.addition(id);
  if (entry && entry.userId !== member.id && !isDj(app, member, guildId)) {
    if (app.settings.get(guildId).djRoleId) throw djOnly(app, guildId);
    throw new UserError('Only the person who added it can use this button.');
  }
}

async function undo(app, interaction, id) {
  requireOwnAddition(app, interaction, id);
  await interaction.deferUpdate();
  const removed = await app.players.undo(id);
  const what = removed.length === 1 ? `**${titleOf(removed[0])}**` : `**${removed.length} tracks**`;
  app.panel.refresh(interaction.guildId);
  await interaction.editReply({ ...card('Removed from queue', what), components: [] });
}

async function playNow(app, interaction, id) {
  requireOwnAddition(app, interaction, id);
  requireCutIn(app, interaction.member, interaction.guildId);
  await interaction.deferUpdate();
  const track = await app.players.playAddition(id);
  await interaction.editReply({ ...card('Playing now', `**${titleOf(track)}**`), components: [] });
}
