/**
 * Mochy Music InnerTube API Client
 * Adapted from Mochy-Music innertube Kotlin provider
 */
const { cache } = require('./cache');

const YTM_ORIGIN = 'https://music.youtube.com';
const YT_ORIGIN = 'https://www.youtube.com';

const CLIENT_WEB_REMIX = {
  clientName: 'WEB_REMIX',
  clientVersion: '1.20260707.12.00',
  clientId: '67',
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0'
};

const CLIENT_IOS = {
  clientName: 'IOS',
  clientVersion: '21.03.1',
  clientId: '5',
  osVersion: '18.2.22C152',
  userAgent: 'com.google.ios.youtube/21.03.1 (iPhone16,2; U; CPU iOS 18_2 like Mac OS X;)'
};

let cachedVisitorData = null;
let visitorDataExpiry = 0;

/**
 * Mint and maintain a visitorData session token like Mochy-Music
 */
async function getVisitorData() {
  if (cachedVisitorData && Date.now() < visitorDataExpiry) {
    return cachedVisitorData;
  }
  try {
    const res = await fetch('https://www.youtube.com/youtubei/v1/visitor_id', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': CLIENT_WEB_REMIX.userAgent
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB',
            clientVersion: '2.20240708.00.00',
            gl: 'US',
            hl: 'en'
          }
        }
      })
    });
    if (res.ok) {
      const data = await res.json();
      const visitor = data.responseContext?.visitorData;
      if (visitor) {
        cachedVisitorData = visitor;
        visitorDataExpiry = Date.now() + 86400 * 1000; // 24 hours
        return visitor;
      }
    }
  } catch (err) {
    // If visitor_id fails, continue without visitorData
  }
  return null;
}

const CLIENT_VISIONOS = {
  clientName: 'VISIONOS',
  clientVersion: '1.04',
  clientId: '101',
  userAgent: 'com.google.visionos.youtube/1.04(RealityDevice17,1; U; CPU visionOS 26_6_0 like Mac OS X; US)',
  osName: 'visionOS',
  osVersion: '26.6.0.23O770',
  deviceMake: 'Apple',
  deviceModel: 'RealityDevice17,1',
  clientScreen: 'WATCH',
  platform: 'MOBILE',
  apiFormatVersion: '2'
};

/**
 * Perform an InnerTube POST request
 */
async function callInnerTube(endpoint, body, client = CLIENT_WEB_REMIX, origin = YTM_ORIGIN) {
  const visitorData = await getVisitorData();
  const url = `${origin}/youtubei/v1/${endpoint}?prettyPrint=false`;
  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': client.userAgent,
    'X-YouTube-Client-Name': client.clientId,
    'X-YouTube-Client-Version': client.clientVersion,
    'X-Goog-Api-Format-Version': client.apiFormatVersion || '1'
  };

  if (visitorData) {
    headers['X-Goog-Visitor-Id'] = visitorData;
  }

  if (origin === YTM_ORIGIN) {
    headers['Origin'] = YTM_ORIGIN;
    headers['Referer'] = `${YTM_ORIGIN}/`;
  }

  const payload = {
    context: {
      client: {
        clientName: client.clientName,
        clientVersion: client.clientVersion,
        gl: 'US',
        hl: 'en',
        ...(client.osName ? { osName: client.osName } : {}),
        ...(client.osVersion ? { osVersion: client.osVersion } : {}),
        ...(client.deviceMake ? { deviceMake: client.deviceMake } : {}),
        ...(client.deviceModel ? { deviceModel: client.deviceModel } : {}),
        ...(client.clientScreen ? { clientScreen: client.clientScreen } : {}),
        ...(client.platform ? { platform: client.platform } : {}),
        ...(visitorData ? { visitorData } : {})
      }
    },
    ...body
  };

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    throw new Error(`InnerTube HTTP error ${res.status}: ${res.statusText}`);
  }

  return await res.json();
}

/**
 * Extract text runs from InnerTube structure
 */
function getText(obj) {
  if (!obj) return '';
  if (typeof obj === 'string') return obj;
  if (obj.simpleText) return obj.simpleText;
  if (Array.isArray(obj.runs)) {
    return obj.runs.map(r => r.text || '').join('');
  }
  return '';
}

/**
 * Format milliseconds/seconds into mm:ss
 */
function parseDurationText(text) {
  if (!text) return 0;
  const parts = text.split(':').map(Number);
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  } else if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return 0;
}

/**
 * Extract thumbnails list
 */
function getThumbnails(obj) {
  if (!obj) return [];
  const list = obj.thumbnails || obj.thumbnail?.thumbnails || obj.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
  return list.map(t => ({
    url: t.url,
    width: t.width,
    height: t.height
  }));
}

/**
 * Parse a MusicResponsiveListItemRenderer item
 */
function parseMusicItem(renderer) {
  if (!renderer) return null;

  const flexColumns = renderer.flexColumns || [];
  const col0Renderer = flexColumns[0]?.musicResponsiveListItemFlexColumnRenderer;
  const col0Text = col0Renderer?.text;
  const title = getText(col0Text);
  
  // Extract id
  const navEndpoint = col0Text?.runs?.[0]?.navigationEndpoint || 
                      renderer.navigationEndpoint || 
                      renderer.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint;
  
  const videoId = navEndpoint?.watchEndpoint?.videoId || renderer.playlistItemData?.videoId;
  const browseId = navEndpoint?.browseEndpoint?.browseId;

  // Extract artists, album, duration from col1 and col2
  const col1Renderer = flexColumns[1]?.musicResponsiveListItemFlexColumnRenderer;
  const col1Runs = col1Renderer?.text?.runs || [];
  const col1Texts = col1Runs.map(r => r.text).filter(t => t && t !== ' • ');

  let type = 'song';
  let artists = [];
  let album = null;
  let durationText = '';

  if (col1Runs.length > 0) {
    for (let i = 0; i < col1Runs.length; i++) {
      const run = col1Runs[i];
      if (!run.text || run.text === ' • ') continue;
      
      const endpoint = run.navigationEndpoint?.browseEndpoint;
      if (endpoint?.browseEndpointContextSupportedConfigs?.musicVideoType === 'MUSIC_VIDEO_TYPE_UGC') {
        type = 'video';
      }
      if (endpoint?.browseId?.startsWith('UC')) {
        artists.push({ name: run.text, id: endpoint.browseId });
      } else if (endpoint?.browseId?.startsWith('MPREb_') || endpoint?.browseId?.startsWith('FEmusic_library_privately_owned_release_detail_b_')) {
        album = { name: run.text, id: endpoint.browseId };
      }
    }

    const lastText = col1Texts[col1Texts.length - 1] || '';
    if (lastText.includes(':')) {
      durationText = lastText;
    }
  }

  // Check 3rd flexColumn if duration/album is there
  if (flexColumns.length > 2) {
    const col2Runs = flexColumns[2]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
    for (const run of col2Runs) {
      if (run.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('MPREb_')) {
        album = { name: run.text, id: run.navigationEndpoint.browseEndpoint.browseId };
      } else if (run.text && run.text.includes(':')) {
        durationText = run.text;
      }
    }
  }

  // Fallback artist name
  const artistName = artists.map(a => a.name).join(', ') || col1Texts[0] || 'Unknown Artist';
  const thumbs = getThumbnails(renderer.thumbnail);

  return {
    id: videoId || browseId || null,
    videoId: videoId || null,
    browseId: browseId || null,
    title: title || 'Unknown Title',
    artist: artistName,
    artists: artists.length > 0 ? artists : [{ name: artistName, id: null }],
    album: album,
    duration: durationText,
    durationSeconds: parseDurationText(durationText),
    thumbnails: thumbs,
    thumbnail: thumbs.length > 0 ? thumbs[thumbs.length - 1].url : null,
    type: videoId ? 'song' : (browseId?.startsWith('UC') ? 'artist' : (browseId?.startsWith('VL') ? 'playlist' : 'album'))
  };
}

/**
 * Search YouTube Music
 */
async function searchMusic(query, filter = 'all') {
  const cacheKey = `search:${filter}:${query.toLowerCase().trim()}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const paramsMap = {
    songs: 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D',
    videos: 'EgWKAQIQAWoKEAkQBRAKEAMQBA%3D%3D',
    albums: 'EgWKAQIYAWoKEAkQBRAKEAMQBA%3D%3D',
    artists: 'EgWKAQIgAWoKEAkQBRAKEAMQBA%3D%3D',
    playlists: 'EgWKAQIoAWoKEAkQBRAKEAMQBA%3D%3D'
  };

  const body = { query };
  if (paramsMap[filter]) {
    body.params = paramsMap[filter];
  }

  const response = await callInnerTube('search', body, CLIENT_WEB_REMIX);
  const items = [];

  const contents = response.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];

  for (const section of contents) {
    if (section.musicShelfRenderer) {
      const shelfItems = section.musicShelfRenderer.contents || [];
      for (const item of shelfItems) {
        if (item.musicResponsiveListItemRenderer) {
          const parsed = parseMusicItem(item.musicResponsiveListItemRenderer);
          if (parsed && parsed.id) items.push(parsed);
        }
      }
    } else if (section.musicCardShelfRenderer) {
      // Top result card
      const card = section.musicCardShelfRenderer;
      const title = getText(card.title);
      const videoId = card.onTap?.watchEndpoint?.videoId;
      const browseId = card.onTap?.browseEndpoint?.browseId;
      const subtitle = getText(card.subtitle);
      const thumbs = getThumbnails(card.thumbnail);

      if (title) {
        items.unshift({
          id: videoId || browseId || null,
          videoId: videoId || null,
          browseId: browseId || null,
          title,
          artist: subtitle.split('•')?.[1]?.trim() || subtitle,
          duration: subtitle.split('•')?.[2]?.trim() || '',
          durationSeconds: parseDurationText(subtitle.split('•')?.[2]?.trim()),
          thumbnails: thumbs,
          thumbnail: thumbs.length > 0 ? thumbs[thumbs.length - 1].url : null,
          type: videoId ? 'song' : 'top_result',
          isTopResult: true
        });
      }

      // Additional items inside card
      const cardContents = card.contents || [];
      for (const item of cardContents) {
        if (item.musicResponsiveListItemRenderer) {
          const parsed = parseMusicItem(item.musicResponsiveListItemRenderer);
          if (parsed && parsed.id) items.push(parsed);
        }
      }
    }
  }

  // Deduplicate
  const unique = [];
  const seen = new Set();
  for (const item of items) {
    if (item.id && !seen.has(item.id)) {
      seen.add(item.id);
      unique.push(item);
    }
  }

  const result = {
    query,
    filter,
    total: unique.length,
    results: unique
  };

  cache.set(cacheKey, result, 900); // 15 min cache
  return result;
}

/**
 * Get Search Suggestions
 */
async function getSearchSuggestions(query) {
  const cacheKey = `suggest:${query.toLowerCase().trim()}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const response = await callInnerTube('music/get_search_suggestions', { input: query }, CLIENT_WEB_REMIX);
  const contents = response.contents?.[0]?.searchSuggestionsSectionRenderer?.contents || [];

  const suggestions = contents.map(c => {
    return c.searchSuggestionRenderer?.suggestion?.runs?.map(r => r.text).join('') || '';
  }).filter(Boolean);

  const result = {
    query,
    suggestions
  };

  cache.set(cacheKey, result, 1800); // 30 min cache
  return result;
}

/**
 * Get Song Details and Direct Streaming URLs with client fallback
 */
async function getSongDetailsAndStream(videoId) {
  const cacheKey = `song:${videoId}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  // Try VISIONOS first, fallback to IOS
  let playerResponse = null;
  let playability = null;

  try {
    playerResponse = await callInnerTube('player', { videoId }, CLIENT_VISIONOS, YT_ORIGIN);
    playability = playerResponse?.playabilityStatus || {};
  } catch (err) {
    // Continue to fallback
  }

  if (!playerResponse || playability.status !== 'OK') {
    try {
      playerResponse = await callInnerTube('player', { videoId }, CLIENT_IOS, YTM_ORIGIN);
      playability = playerResponse?.playabilityStatus || {};
    } catch (err2) {
      // Continue
    }
  }

  const videoDetails = playerResponse?.videoDetails || {};

  if (!playability || (playability.status && playability.status !== 'OK')) {
    throw new Error(`Song is not playable: ${playability?.reason || playability?.status || 'Unknown error'}`);
  }

  const streamingData = playerResponse?.streamingData || {};
  const adaptiveFormats = streamingData.adaptiveFormats || [];
  const normalFormats = streamingData.formats || [];
  const allFormats = [...adaptiveFormats, ...normalFormats];

  // Filter audio streams
  const audioStreams = allFormats
    .filter(f => (f.mimeType || '').includes('audio') && f.url)
    .map(f => {
      const isM4a = (f.mimeType || '').includes('mp4');
      const isOpus = (f.mimeType || '').includes('webm');
      return {
        itag: f.itag,
        mimeType: f.mimeType,
        format: isM4a ? 'm4a' : (isOpus ? 'opus' : 'audio'),
        bitrate: f.bitrate,
        averageBitrate: f.averageBitrate || f.bitrate,
        sampleRate: f.audioSampleRate,
        audioChannels: f.audioChannels,
        audioQuality: f.audioQuality || 'AUDIO_QUALITY_MEDIUM',
        contentLength: f.contentLength ? parseInt(f.contentLength, 10) : null,
        url: f.url
      };
    })
    .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));

  const bestAudio = audioStreams[0] || null;
  const thumbs = getThumbnails(videoDetails.thumbnail);

  const result = {
    id: videoId,
    title: videoDetails.title || 'Unknown Title',
    artist: videoDetails.author || 'Unknown Artist',
    channelId: videoDetails.channelId || null,
    durationSeconds: parseInt(videoDetails.lengthSeconds || '0', 10),
    viewCount: parseInt(videoDetails.viewCount || '0', 10),
    description: videoDetails.shortDescription || '',
    thumbnails: thumbs,
    thumbnail: thumbs.length > 0 ? thumbs[thumbs.length - 1].url : null,
    stream: {
      url: bestAudio?.url || null,
      bitrate: bestAudio?.bitrate || null,
      format: bestAudio?.format || null,
      mimeType: bestAudio?.mimeType || null,
      audioQuality: bestAudio?.audioQuality || null,
      contentLength: bestAudio?.contentLength || null
    },
    audioFormats: audioStreams
  };

  cache.set(cacheKey, result, 7200); // 2 hours cache for streams
  return result;
}

/**
 * Get Up Next / Related Tracks
 */
async function getRelatedTracks(videoId) {
  const cacheKey = `related:${videoId}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  let response = null;
  try {
    response = await callInnerTube('next', { videoId, playlistId: `RDAMVM${videoId}`, isAudioOnly: true }, CLIENT_WEB_REMIX);
  } catch (err) {
    try {
      response = await callInnerTube('next', { videoId, isAudioOnly: true }, CLIENT_WEB_REMIX);
    } catch (err2) {
      throw err;
    }
  }

  const tabs = response.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs || [];
  const queueRenderer = tabs[0]?.tabRenderer?.content?.musicQueueRenderer;
  const items = queueRenderer?.content?.playlistPanelRenderer?.contents || [];

  const seenIds = new Set([videoId]);
  const seenTitles = new Set();
  const cleanTitle = (str) => String(str || '').toLowerCase().replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^a-z0-9]/g, '').trim();

  const tracks = [];
  for (const i of items) {
    const r = i.playlistPanelVideoRenderer;
    if (!r || !r.videoId || seenIds.has(r.videoId)) continue;
    const title = getText(r.title);
    if (!title) continue;
    const cTitle = cleanTitle(title);
    if (cTitle && seenTitles.has(cTitle)) continue;
    if (cTitle) seenTitles.add(cTitle);
    seenIds.add(r.videoId);

    const artist = getText(r.longBylineText) || getText(r.shortBylineText);
    const duration = getText(r.lengthText);
    const thumbs = getThumbnails(r.thumbnail);
    tracks.push({
      id: r.videoId,
      title,
      artist,
      duration,
      durationSeconds: parseDurationText(duration),
      thumbnails: thumbs,
      thumbnail: thumbs.length > 0 ? thumbs[thumbs.length - 1].url : null
    });
  }

  const result = {
    videoId,
    total: tracks.length,
    tracks
  };

  cache.set(cacheKey, result, 1800);
  return result;
}

/**
 * Get Album Details
 */
async function getAlbumDetails(browseId) {
  const cacheKey = `album:${browseId}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const response = await callInnerTube('browse', { browseId }, CLIENT_WEB_REMIX);

  const header = response.header?.musicDetailHeaderRenderer || response.header?.musicResponsiveHeaderRenderer;
  const title = getText(header?.title);
  const subtitle = getText(header?.subtitle);
  const thumbs = getThumbnails(header?.thumbnail);

  const sectionList = response.contents?.twoColumnBrowseResultsRenderer?.secondaryContents?.sectionListRenderer?.contents ||
                      response.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];

  const tracks = [];
  for (const s of sectionList) {
    const items = s.musicShelfRenderer?.contents || s.musicPlaylistShelfRenderer?.contents || [];
    for (const item of items) {
      if (item.musicResponsiveListItemRenderer) {
        const parsed = parseMusicItem(item.musicResponsiveListItemRenderer);
        if (parsed) tracks.push(parsed);
      }
    }
  }

  const result = {
    id: browseId,
    title: title || 'Album',
    subtitle: subtitle || '',
    thumbnails: thumbs,
    thumbnail: thumbs.length > 0 ? thumbs[thumbs.length - 1].url : null,
    totalTracks: tracks.length,
    tracks
  };

  cache.set(cacheKey, result, 3600);
  return result;
}

/**
 * Get Artist Details
 */
async function getArtistDetails(browseId) {
  const cacheKey = `artist:${browseId}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const response = await callInnerTube('browse', { browseId }, CLIENT_WEB_REMIX);

  const header = response.header?.musicImmersiveHeaderRenderer || response.header?.musicVisualHeaderRenderer;
  const name = getText(header?.title);
  const description = getText(header?.description);
  const thumbs = getThumbnails(header?.thumbnail);

  const sectionList = response.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];

  const sections = [];
  for (const s of sectionList) {
    const shelf = s.musicShelfRenderer || s.musicCarouselShelfRenderer;
    if (shelf) {
      const sectionTitle = getText(shelf.title) || 'Section';
      const shelfItems = (shelf.contents || []).map(i => {
        if (i.musicResponsiveListItemRenderer) return parseMusicItem(i.musicResponsiveListItemRenderer);
        if (i.musicTwoRowItemRenderer) {
          const t = i.musicTwoRowItemRenderer;
          const thumbs2 = getThumbnails(t.thumbnailRenderer);
          return {
            id: t.navigationEndpoint?.browseEndpoint?.browseId || t.navigationEndpoint?.watchEndpoint?.videoId,
            title: getText(t.title),
            subtitle: getText(t.subtitle),
            thumbnails: thumbs2,
            thumbnail: thumbs2[thumbs2.length - 1]?.url || null
          };
        }
        return null;
      }).filter(Boolean);

      if (shelfItems.length > 0) {
        sections.push({
          title: sectionTitle,
          items: shelfItems
        });
      }
    }
  }

  const result = {
    id: browseId,
    name: name || 'Artist',
    description: description || '',
    thumbnails: thumbs,
    thumbnail: thumbs.length > 0 ? thumbs[thumbs.length - 1].url : null,
    sections
  };

  cache.set(cacheKey, result, 3600);
  return result;
}

/**
 * Get Trending / Charts
 */
async function getCharts() {
  const cacheKey = 'charts';
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const response = await callInnerTube('browse', { browseId: 'FEmusic_charts' }, CLIENT_WEB_REMIX);
  const sectionList = response.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];

  const charts = [];
  for (const s of sectionList) {
    const shelf = s.musicCarouselShelfRenderer || s.musicShelfRenderer;
    if (shelf) {
      const title = getText(shelf.title);
      const items = (shelf.contents || []).map(i => {
        if (i.musicResponsiveListItemRenderer) return parseMusicItem(i.musicResponsiveListItemRenderer);
        return null;
      }).filter(Boolean);

      if (items.length > 0) {
        charts.push({
          title,
          items
        });
      }
    }
  }

  const result = {
    totalSections: charts.length,
    charts
  };

  cache.set(cacheKey, result, 1800);
  return result;
}

module.exports = {
  getVisitorData,
  callInnerTube,
  CLIENT_VISIONOS,
  CLIENT_IOS,
  CLIENT_WEB_REMIX,
  searchMusic,
  getSearchSuggestions,
  getSongDetailsAndStream,
  getRelatedTracks,
  getAlbumDetails,
  getArtistDetails,
  getCharts
};
