/**
 * Comprehensive Live API Benchmark for 10 Songs
 * Target: https://mochy-music-api.vercel.app
 */
const LIVE_BASE = 'https://mochy-music-api.vercel.app';

const SONGS_TO_TEST = [
  'Arijit Singh Tum Hi Ho',
  'Ed Sheeran Shape of You',
  'Diljit Dosanjh Lover',
  'The Weeknd Blinding Lights',
  'Shreya Ghoshal Sunn Raha Hai',
  'Adele Someone Like You',
  'Sidhu Moose Wala 295',
  'Taylor Swift Blank Space',
  'Atif Aslam Tera Hone Laga Hoon',
  'Queen Bohemian Rhapsody'
];

async function measureRequest(url, options = {}) {
  const start = performance.now();
  const res = await fetch(url, options);
  const durationMs = Math.round(performance.now() - start);
  return { res, durationMs };
}

async function runBenchmark() {
  console.log(`=== LIVE BENCHMARK ON ${LIVE_BASE} ===\n`);

  const results = [];

  for (let i = 0; i < SONGS_TO_TEST.length; i++) {
    const query = SONGS_TO_TEST[i];
    console.log(`[Song ${i + 1}/10] Testing: "${query}"...`);

    const songMetrics = {
      index: i + 1,
      query,
      songTitle: '',
      artist: '',
      videoId: '',
      searchTimeMs: 0,
      detailsTimeMs: 0,
      streamTimeMs: 0,
      cachedStreamTimeMs: 0,
      audioBufferTimeMs: 0,
      audioPlayTimeSec: 0,
      audioStatus: '',
      audioCodec: '',
      bitrate: 0,
      bytesReceived: 0,
      hasLyrics: false,
      lyricsTimeMs: 0,
      error: null
    };

    try {
      // 1. Search
      const searchUrl = `${LIVE_BASE}/api/search?q=${encodeURIComponent(query)}&filter=songs`;
      const { res: searchRes, durationMs: searchMs } = await measureRequest(searchUrl);
      songMetrics.searchTimeMs = searchMs;

      if (!searchRes.ok) {
        throw new Error(`Search failed with HTTP ${searchRes.status}`);
      }

      const searchData = await searchRes.json();
      const firstSong = searchData.results?.[0];
      if (!firstSong || !firstSong.videoId) {
        throw new Error('No song found in search results');
      }

      songMetrics.songTitle = firstSong.title;
      songMetrics.artist = firstSong.artist;
      songMetrics.videoId = firstSong.videoId;

      // 2. Song Details
      const detailsUrl = `${LIVE_BASE}/api/song/${songMetrics.videoId}`;
      const { res: detailsRes, durationMs: detailsMs } = await measureRequest(detailsUrl);
      songMetrics.detailsTimeMs = detailsMs;
      const detailsData = await detailsRes.json();

      // 3. Stream URL Generation
      const streamUrl = `${LIVE_BASE}/api/song/${songMetrics.videoId}/stream?quality=high`;
      const { res: streamRes, durationMs: streamMs } = await measureRequest(streamUrl);
      songMetrics.streamTimeMs = streamMs;
      const streamData = await streamRes.json();

      if (!streamData.streamUrl) {
        throw new Error('No streamUrl generated');
      }

      songMetrics.audioCodec = streamData.format || 'm4a';
      songMetrics.bitrate = streamData.bitrate || 0;

      // 4. Cached Stream URL Latency
      const { durationMs: cachedStreamMs } = await measureRequest(streamUrl);
      songMetrics.cachedStreamTimeMs = cachedStreamMs;

      // 5. Initial Audio Buffer (64KB chunks for instantaneous playback)
      const audioUrl = `${LIVE_BASE}/api/song/${songMetrics.videoId}/audio`;
      const audioStart = performance.now();
      const audioRes = await fetch(audioUrl, {
        headers: { Range: 'bytes=0-65535' } // 64 KB initial stream chunk
      });
      const audioBuffer = await audioRes.arrayBuffer();
      const audioDuration = Math.round(performance.now() - audioStart);

      songMetrics.audioBufferTimeMs = audioDuration;
      songMetrics.audioPlayTimeSec = (audioDuration / 1000).toFixed(2);
      songMetrics.audioStatus = `HTTP ${audioRes.status}`;
      songMetrics.bytesReceived = audioBuffer.byteLength;

      // 6. Lyrics Check
      const lyricsUrl = `${LIVE_BASE}/api/song/${songMetrics.videoId}/lyrics`;
      const { res: lyricsRes, durationMs: lyricsMs } = await measureRequest(lyricsUrl);
      songMetrics.lyricsTimeMs = lyricsMs;
      const lyricsData = await lyricsRes.json().catch(() => ({}));
      songMetrics.hasLyrics = !!(lyricsData.syncedLyrics || lyricsData.plainLyrics);

      console.log(`  ✓ Found: "${songMetrics.songTitle}" by "${songMetrics.artist}" (${songMetrics.videoId})`);
      console.log(`  ✓ Search: ${songMetrics.searchTimeMs}ms | Details: ${songMetrics.detailsTimeMs}ms | Stream: ${songMetrics.streamTimeMs}ms (Cached: ${songMetrics.cachedStreamTimeMs}ms)`);
      console.log(`  ✓ Play ready in: ${songMetrics.audioPlayTimeSec}s (${songMetrics.audioBufferTimeMs}ms) | Buffer: ${songMetrics.bytesReceived} bytes (${songMetrics.audioStatus}) | Bitrate: ${songMetrics.bitrate} bps\n`);
    } catch (err) {
      console.error(`  ✗ Error testing "${query}": ${err.message}\n`);
      songMetrics.error = err.message;
    }

    results.push(songMetrics);
  }

  console.log('\n============================= BENCHMARK SUMMARY TABLE =============================');
  console.table(
    results.map(r => ({
      Song: r.songTitle || r.query,
      Artist: r.artist,
      'Video ID': r.videoId,
      'Search (ms)': r.searchTimeMs,
      'Details (ms)': r.detailsTimeMs,
      'Stream Gen (ms)': r.streamTimeMs,
      'Audio Buffer (ms)': r.audioBufferTimeMs,
      'Play Ready (sec)': `${r.audioPlayTimeSec}s`,
      'Bytes': r.bytesReceived,
      'Lyrics': r.hasLyrics ? 'YES' : 'NO',
      Status: r.error ? `ERR: ${r.error}` : 'OK'
    }))
  );

  // Compute Averages
  const valid = results.filter(r => !r.error);
  if (valid.length > 0) {
    const avgSearch = Math.round(valid.reduce((acc, r) => acc + r.searchTimeMs, 0) / valid.length);
    const avgDetails = Math.round(valid.reduce((acc, r) => acc + r.detailsTimeMs, 0) / valid.length);
    const avgStream = Math.round(valid.reduce((acc, r) => acc + r.streamTimeMs, 0) / valid.length);
    const avgBuffer = Math.round(valid.reduce((acc, r) => acc + r.audioBufferTimeMs, 0) / valid.length);
    const avgPlaySec = (valid.reduce((acc, r) => acc + parseFloat(r.audioPlayTimeSec), 0) / valid.length).toFixed(2);

    console.log('\n--- PERFORMANCE AVERAGES ---');
    console.log(`Average Search Time:          ${avgSearch} ms`);
    console.log(`Average Song Details Time:    ${avgDetails} ms`);
    console.log(`Average Stream URL Time:      ${avgStream} ms`);
    console.log(`Average Audio Buffer Time:    ${avgBuffer} ms`);
    console.log(`Average Play Ready Time:      ${avgPlaySec} seconds`);
  }
}

runBenchmark().catch(console.error);
