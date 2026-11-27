/**
 * Mochy Music Lyrics Provider
 * Adapted from Mochy-Music LrcLib Kotlin provider
 */
const { cache } = require('./cache');

const LRCLIB_API = 'https://lrclib.net/api';
const USER_AGENT = 'Mochy-Music-API (+https://github.com/fixerror276-prog/mochy-music-api)';

const TITLE_CLEANUP_PATTERNS = [
  /\s*\(.*?(official|video|audio|lyrics|lyric|visualizer|hd|hq|4k|remaster|remix|live|acoustic|version|edit|extended|radio|clean|explicit).*?\)/gi,
  /\s*\[.*?(official|video|audio|lyrics|lyric|visualizer|hd|hq|4k|remaster|remix|live|acoustic|version|edit|extended|radio|clean|explicit).*?\]/gi,
  /\s*【.*?】/g,
  /\s*\|.*$/g,
  /\s*-\s*(official|video|audio|lyrics|lyric|visualizer).*$/gi,
  /\s*\(feat\..*?\)/gi,
  /\s*\(ft\..*?\)/gi,
  /\s*feat\..*$/gi,
  /\s*ft\..*$/gi
];

const ARTIST_SEPARATORS = [' & ', ' and ', ', ', ' x ', ' X ', ' feat. ', ' feat ', ' ft. ', ' ft ', ' featuring ', ' with '];

function cleanTitle(title = '') {
  let cleaned = title.trim();
  for (const pattern of TITLE_CLEANUP_PATTERNS) {
    cleaned = cleaned.replace(pattern, '');
  }
  return cleaned.trim();
}

function cleanArtist(artist = '') {
  let cleaned = artist.trim();
  for (const sep of ARTIST_SEPARATORS) {
    const idx = cleaned.toLowerCase().indexOf(sep.toLowerCase());
    if (idx !== -1) {
      cleaned = cleaned.substring(0, idx);
      break;
    }
  }
  return cleaned.trim();
}

/**
 * Parse standard LRC format string into parsed timed lyric lines
 */
function parseLrc(lrcText = '') {
  if (!lrcText) return [];
  const lines = lrcText.split('\n');
  const result = [];
  const timeRegex = /\[(\d{2}):(\d{2})\.(\d{2,3})\](.*)/;

  for (const line of lines) {
    const match = timeRegex.exec(line.trim());
    if (match) {
      const minutes = parseInt(match[1], 10);
      const seconds = parseInt(match[2], 10);
      const ms = match[3].length === 2 ? parseInt(match[3], 10) * 10 : parseInt(match[3], 10);
      const timeMs = minutes * 60000 + seconds * 1000 + ms;
      const text = match[4].trim();
      result.push({
        time: timeMs,
        timeFormatted: `${match[1]}:${match[2]}.${match[3]}`,
        text
      });
    }
  }
  return result;
}

/**
 * Fetch lyrics from LRCLIB
 */
async function getLyrics({ trackName, artistName, albumName, duration }) {
  const cleanedTitle = cleanTitle(trackName);
  const cleanedArtist = cleanArtist(artistName);

  const cacheKey = `lyrics:${cleanedArtist.toLowerCase()}:${cleanedTitle.toLowerCase()}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  // 1. Try exact match with /api/get
  try {
    const params = new URLSearchParams();
    if (cleanedTitle) params.append('track_name', cleanedTitle);
    if (cleanedArtist) params.append('artist_name', cleanedArtist);
    if (albumName) params.append('album_name', albumName);
    if (duration) params.append('duration', Math.round(duration));

    const res = await fetch(`${LRCLIB_API}/get?${params.toString()}`, {
      headers: { 'User-Agent': USER_AGENT }
    });

    if (res.ok) {
      const data = await res.json();
      if (data && (data.syncedLyrics || data.plainLyrics)) {
        const result = {
          id: data.id,
          trackName: data.trackName,
          artistName: data.artistName,
          albumName: data.albumName,
          duration: data.duration,
          instrumental: data.instrumental || false,
          plainLyrics: data.plainLyrics || null,
          syncedLyrics: data.syncedLyrics || null,
          parsedSyncedLyrics: parseLrc(data.syncedLyrics),
          source: 'lrclib'
        };
        cache.set(cacheKey, result, 86400); // 24h cache
        return result;
      }
    }
  } catch (e) {
    // Fall through to search
  }

  // 2. Try search with /api/search
  try {
    const query = `${cleanedArtist} ${cleanedTitle}`.trim();
    const res = await fetch(`${LRCLIB_API}/search?q=${encodeURIComponent(query)}`, {
      headers: { 'User-Agent': USER_AGENT }
    });

    if (res.ok) {
      const list = await res.json();
      if (Array.isArray(list) && list.length > 0) {
        // Choose best matching
        const best = list[0];
        const result = {
          id: best.id,
          trackName: best.trackName,
          artistName: best.artistName,
          albumName: best.albumName,
          duration: best.duration,
          instrumental: best.instrumental || false,
          plainLyrics: best.plainLyrics || null,
          syncedLyrics: best.syncedLyrics || null,
          parsedSyncedLyrics: parseLrc(best.syncedLyrics),
          source: 'lrclib'
        };
        cache.set(cacheKey, result, 86400);
        return result;
      }
    }
  } catch (e) {
    // Ignore error
  }

  return {
    trackName,
    artistName,
    plainLyrics: null,
    syncedLyrics: null,
    parsedSyncedLyrics: [],
    message: 'Lyrics not found'
  };
}

module.exports = {
  cleanTitle,
  cleanArtist,
  parseLrc,
  getLyrics
};
