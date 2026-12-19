import { env } from '../config/env';

interface ShareableEvent {
  _id: unknown;
  title: string;
  venue: string;
  city?: string;
  startDate: Date | string;
}

/** Public page for an event. It carries Open Graph tags, so social networks show a rich preview. */
export function eventPublicUrl(eventId: string): string {
  return `${env.appUrl}/events/${eventId}`;
}

export function buildShareLinks(event: ShareableEvent) {
  const url = eventPublicUrl(String(event._id));
  const date = new Date(event.startDate).toLocaleDateString('en-NG', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const place = event.city ? `${event.venue}, ${event.city}` : event.venue;
  const text = `${event.title} - ${date} at ${place}. Get your tickets on Eventful!`;

  const u = encodeURIComponent(url);
  const t = encodeURIComponent(text);

  return {
    url,
    text,
    links: {
      x: `https://twitter.com/intent/tweet?text=${t}&url=${u}`,
      facebook: `https://www.facebook.com/sharer/sharer.php?u=${u}`,
      linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${u}`,
      whatsapp: `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`,
      telegram: `https://t.me/share/url?url=${u}&text=${t}`,
      reddit: `https://www.reddit.com/submit?url=${u}&title=${encodeURIComponent(event.title)}`,
      email: `mailto:?subject=${encodeURIComponent(event.title)}&body=${encodeURIComponent(`${text}\n\n${url}`)}`,
    },
  };
}
