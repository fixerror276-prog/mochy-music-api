const express = require('express');
const cors = require('cors');
const { cache } = require('./cache');
const {
  searchMusic,
  getSearchSuggestions,
  getSongDetailsAndStream,
  getRelatedTracks,
  getAlbumDetails,
  getArtistDetails,
  getCharts
} = require('./innertube');
const { getLyrics } = require('./lyrics');

const app = express();
app.use(cors());
app.use(express.json());

// Performance & timing middleware
app.use((req, res, next) => {
  const start = Date.now();
  const origJson = res.json.bind(res);
  res.json = (body) => {
    if (!res.headersSent) {
      res.setHeader('X-Response-Time', `${Date.now() - start}ms`);
    }
    return origJson(body);
  };
  next();
});

// Cache control helper
const setCacheHeaders = (res, maxAge = 3600) => {
  res.setHeader('Cache-Control', `public, s-maxage=${maxAge}, stale-while-revalidate=86400`);
};

// Root & Health status
app.get(['/', '/api', '/api/health'], (req, res) => {
  setCacheHeaders(res, 60);
  res.json({
    status: 'online',
    name: 'Mochy Music REST API',
    version: '1.0.0',
    description: 'High-performance Node.js REST API adapted from Mochy-Music provider logic',
    cache: cache.stats(),
    endpoints: {
      search: 'GET /api/search?q={query}&filter={all|songs|videos|albums|artists|playlists}',
      suggestions: 'GET /api/search/suggestions?q={query}',
      songDetails: 'GET /api/song/:id',
      streamUrl: 'GET /api/song/:id/stream',
      directAudio: 'GET /api/song/:id/audio (supports HTTP 206 Range playback)',
      lyrics: 'GET /api/song/:id/lyrics or GET /api/lyrics?track={name}&artist={artist}',
      related: 'GET /api/song/:id/related',
      album: 'GET /api/album/:id',
      artist: 'GET /api/artist/:id',
      charts: 'GET /api/charts'
    }
  });
});

// 1. Search
app.get('/api/search', async (req, res) => {
  const q = req.query.q || req.query.query;
  const filter = req.query.filter || 'all';

  if (!q) {
    return res.status(400).json({ error: 'Query parameter "q" is required' });
  }

  try {
    const data = await searchMusic(q, filter);
    setCacheHeaders(res, 900);
    res.json({ success: true, ...data });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 2. Search Suggestions
app.get('/api/search/suggestions', async (req, res) => {
  const q = req.query.q || req.query.query;
  if (!q) {
    return res.status(400).json({ error: 'Query parameter "q" is required' });
  }

  try {
    const data = await getSearchSuggestions(q);
    setCacheHeaders(res, 1800);
    res.json({ success: true, ...data });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 3. Song Details & Streams
app.get(['/api/song/:id', '/api/song'], async (req, res) => {
  const id = req.params.id || req.query.id;
  if (!id) {
    return res.status(400).json({ error: 'Song ID is required' });
  }

  try {
    const data = await getSongDetailsAndStream(id);
    setCacheHeaders(res, 3600);
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 4. Streaming URL endpoint
app.get(['/api/song/:id/stream', '/api/stream'], async (req, res) => {
  const id = req.params.id || req.query.id;
  const quality = req.query.quality || 'auto'; // 'high', 'medium', 'low'

  if (!id) {
    return res.status(400).json({ error: 'Song ID is required' });
  }

  try {
    const details = await getSongDetailsAndStream(id);
    let selectedFormat = details.stream;

    if (quality === 'low') {
      selectedFormat = details.audioFormats[details.audioFormats.length - 1] || details.stream;
    } else if (quality === 'medium') {
      const midIdx = Math.floor(details.audioFormats.length / 2);
      selectedFormat = details.audioFormats[midIdx] || details.stream;
    } else if (quality === 'high') {
      selectedFormat = details.audioFormats[0] || details.stream;
    }

    setCacheHeaders(res, 7200);
    res.json({
      success: true,
      id,
      title: details.title,
      artist: details.artist,
      durationSeconds: details.durationSeconds,
      thumbnail: details.thumbnail,
      streamUrl: selectedFormat.url,
      format: selectedFormat.format,
      bitrate: selectedFormat.bitrate,
      mimeType: selectedFormat.mimeType,
      audioQuality: selectedFormat.audioQuality,
      contentLength: selectedFormat.contentLength,
      allFormats: details.audioFormats
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 5. Direct Audio Streaming Proxy (HTTP 206 Partial Content / Range support)
app.get(['/api/song/:id/audio', '/api/audio'], async (req, res) => {
  const id = req.params.id || req.query.id;
  if (!id) {
    return res.status(400).json({ error: 'Song ID is required' });
  }

  try {
    const details = await getSongDetailsAndStream(id);
    const audioUrl = details.stream?.url;

    if (!audioUrl) {
      return res.status(404).json({ error: 'Stream URL not available' });
    }

    const headers = {
      'User-Agent': 'com.google.ios.youtube/21.03.1 (iPhone16,2; U; CPU iOS 18_2 like Mac OS X;)'
    };
    if (req.headers.range) {
      headers['Range'] = req.headers.range;
    }

    const upstreamRes = await fetch(audioUrl, { headers });

    res.status(upstreamRes.status);
    const contentType = upstreamRes.headers.get('content-type');
    const contentRange = upstreamRes.headers.get('content-range');
    const contentLength = upstreamRes.headers.get('content-length');

    if (contentType) res.setHeader('Content-Type', contentType);
    if (contentRange) res.setHeader('Content-Range', contentRange);
    if (contentLength) res.setHeader('Content-Length', contentLength);
    res.setHeader('Accept-Ranges', 'bytes');
    setCacheHeaders(res, 7200);

    const reader = upstreamRes.body.getReader();
    const pump = async () => {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(value);
        }
        res.end();
      } catch (err) {
        res.end();
      }
    };
    pump();
  } catch (error) {
    if (!res.headersSent) {
      res.status(500).json({ success: false, error: error.message });
    }
  }
});

// 6. Lyrics
app.get(['/api/song/:id/lyrics', '/api/lyrics'], async (req, res) => {
  const id = req.params.id || req.query.id;
  let trackName = req.query.track || req.query.title;
  let artistName = req.query.artist;
  let duration = req.query.duration ? parseFloat(req.query.duration) : null;
  let albumName = req.query.album;

  try {
    // If id provided, get song details first
    if (id && (!trackName || !artistName)) {
      const details = await getSongDetailsAndStream(id);
      trackName = trackName || details.title;
      artistName = artistName || details.artist;
      duration = duration || details.durationSeconds;
    }

    if (!trackName) {
      return res.status(400).json({ error: 'Song title or ID is required for lyrics' });
    }

    const lyricsData = await getLyrics({
      trackName,
      artistName: artistName || '',
      albumName: albumName || '',
      duration: duration || null
    });

    setCacheHeaders(res, 86400);
    res.json({
      success: true,
      id: id || null,
      ...lyricsData
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 7. Related Tracks
app.get(['/api/song/:id/related', '/api/related'], async (req, res) => {
  const id = req.params.id || req.query.id;
  if (!id) {
    return res.status(400).json({ error: 'Song ID is required' });
  }

  try {
    const data = await getRelatedTracks(id);
    setCacheHeaders(res, 1800);
    res.json({ success: true, ...data });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 8. Album Details
app.get(['/api/album/:id', '/api/album'], async (req, res) => {
  const id = req.params.id || req.query.id;
  if (!id) {
    return res.status(400).json({ error: 'Album browse ID is required' });
  }

  try {
    const data = await getAlbumDetails(id);
    setCacheHeaders(res, 3600);
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 9. Artist Details
app.get(['/api/artist/:id', '/api/artist'], async (req, res) => {
  const id = req.params.id || req.query.id;
  if (!id) {
    return res.status(400).json({ error: 'Artist browse ID is required' });
  }

  try {
    const data = await getArtistDetails(id);
    setCacheHeaders(res, 3600);
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// 10. Charts
app.get('/api/charts', async (req, res) => {
  try {
    const data = await getCharts();
    setCacheHeaders(res, 1800);
    res.json({ success: true, ...data });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Debug player endpoint for live diagnostics
app.get('/api/debug-player', async (req, res) => {
  const id = req.query.id || 'xTvyyoF_LZY';
  try {
    const { getVisitorData, callInnerTube, CLIENT_VISIONOS, CLIENT_IOS } = require('./innertube');
    const visitor = await getVisitorData();
    
    const results = {};
    const clients = [
      { name: 'VISIONOS', client: CLIENT_VISIONOS, origin: 'https://www.youtube.com' },
      { name: 'IOS', client: CLIENT_IOS, origin: 'https://music.youtube.com' }
    ];

    for (const c of clients) {
      try {
        const resp = await callInnerTube('player', { videoId: id }, c.client, c.origin);
        const playability = resp.playabilityStatus || {};
        const formats = (resp.streamingData?.adaptiveFormats || []).concat(resp.streamingData?.formats || []);
        const audio = formats.filter(f => (f.mimeType || '').includes('audio') && f.url);
        results[c.name] = {
          playabilityStatus: playability.status,
          reason: playability.reason,
          audioStreams: audio.length,
          sampleUrl: audio[0]?.url ? audio[0].url.substring(0, 60) + '...' : null
        };
      } catch (err) {
        results[c.name] = { error: err.message };
      }
    }

    res.json({ id, visitor, results });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Endpoint not found', path: req.path });
});

// Standalone server mode
if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`Mochy Music API server listening on http://localhost:${PORT}`);
  });
}

module.exports = app;
