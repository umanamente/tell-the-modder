import { channelsFor } from './channels/index.js';

// Messages to the channels of the author. Each waits in the database until its channel has taken it.

const day = 86400000;
// A channel that is broken for longer gets no old messages. The reports themselves stay in the tracker.
const maxAge = 7 * day;
// The request that made a message also delivers it. The hourly run leaves it this time.
const pause = 60000;
const perRun = 20;

/** A text of the server itself: an issue in the tracker, and a message to all channels. */
export async function tell(context, title, text, links = []) {
  // The tracker of the server is read only through the channels.
  if (!context.tracker.pages) {
    await context.tracker.open(title, [text, ...links.map(({ title, url }) => `[${title}](${url})`)].join('\n\n'));
  }
  await notify(context, { kind: 'notice', title, text, links });
}

/** Never throws. What a channel does not take now, the hourly run sends again. A text of the server itself has no mod. */
export async function notify({ reports, channels }, message, mod) {
  await Promise.all(channelsFor(channels, mod).map(async channel => {
    try {
      const own = forChannel(message, channel);
      const id = await reports.addMessage(channel.name, JSON.stringify(own), Date.now());
      await channel.send(own);
      await reports.removeMessage(id);
    } catch (error) { console.error(`${channel.name}: ${error.message}`); }
  }));
}

// The page with all reports is not for the readers of one mod, so only the others get a link that leads there.
const forChannel = (message, { mods }) => ({
  ...message, links: message.links.map(({ wide, ...link }) => wide && !mods?.length ? { ...link, url: wide } : link),
});

export async function retryMessages({ reports, channels }) {
  const broken = new Set();
  for (const { id, time, channel: name, body } of await reports.messages(Date.now() - pause, perRun)) {
    const channel = channels.find(channel => channel.name === name);
    if (!channel || time < Date.now() - maxAge) {
      await reports.removeMessage(id);
      continue;
    }
    if (broken.has(name)) continue;
    try {
      await channel.send(JSON.parse(body));
      await reports.removeMessage(id);
    } catch (error) {
      console.error(`${name}: ${error.message}`);
      broken.add(name);
    }
  }
}
