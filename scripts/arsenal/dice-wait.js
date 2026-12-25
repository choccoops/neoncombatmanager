/**
 * Once a card's 3D dice have landed. Cyberpunk RED 0.93 posts the card with its roll and Dice So
 * Nice throws the dice then, so what follows an attack (its animation, sounds, areas and defence
 * prompts) waits here, or it would give the result away. At once without Dice So Nice; never more
 * than `limit` ms.
 */
export async function diceSettled(message, { limit = 8000 } = {}) {
  await null; // Dice So Nice marks the message in its own createChatMessage hook
  if (!diceRolling(message)) return;
  let timer = null;
  try {
    await Promise.race([
      game.dice3d.waitFor3DAnimationByMessageID(message.id),
      new Promise((resolve) => (timer = setTimeout(resolve, limit)))
    ]);
  } catch (err) {
    console.warn("cpr-neon-combat-manager | Dice So Nice", err);
  } finally {
    clearTimeout(timer);
  }
}

/** Are a card's 3D dice still in the air? */
export const diceRolling = (message) => !!message?._dice3danimating && typeof game.dice3d?.waitFor3DAnimationByMessageID === "function";
