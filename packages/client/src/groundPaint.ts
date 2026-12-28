/** Paints the menu's ground: once, with its structures, unless their pictures are slow or cannot be made. */

/** How long the menu stays black waiting for the structures, ms. */
export const ART_WAIT_MS = 2500;

/**
 * `paint` makes the ground's picture and `show` puts it up. `art` is undefined if the structures could not be drawn: the ground
 * then comes without them. If they take longer than `ART_WAIT_MS` it also comes without them, and once more when they are
 * there. Resolves, whatever fails, when there is something to look at.
 */
export async function layGround<Art, Picture>(art: Promise<Art | undefined>, paint: (art?: Art) => Promise<Picture | undefined>, show: (picture: Picture) => void): Promise<void> {
  let bare = false;
  const lay = async (standing?: Art): Promise<void> => {
    let picture = standing && (await paint(standing).catch(() => undefined));
    if (!picture && !bare) {
      bare = true;
      picture = await paint().catch(() => undefined);
    }
    if (picture) show(picture);
  };
  const made = art.catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<undefined>((done) => {
    timer = setTimeout(() => done(undefined), ART_WAIT_MS);
  });
  const first = await Promise.race([made.then((a) => ({ a })), slow]);
  clearTimeout(timer);
  await lay(first?.a);
  if (!first) void made.then((a) => a && lay(a));
}
