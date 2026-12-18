// v1.1.0 - stream links are now checked before being returned; web pages are never
// handed to the player as a "stream" any more. Search `!vfdebug` to see where it fails.
var VF_VERSION = "1.1.0";
var VF_TRACE = [];
var VF_UA = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Mobile Safari/537.36";
function vfTrace(msg) { VF_TRACE.push(String(msg).slice(0, 220)); console.log(msg); }

async function searchResults(keyword) {
    try {
        let transformedResults = [];

        const dbg = String(keyword || "").trim().match(/^!vfdebug(?:\s+(\S+))?$/i);
        if (dbg) return await vfDebug(dbg[1] || "movie/385687");

        const keywordGroups = {
            trending: ["!trending", "!hot", "!tr", "!!"],
            topRatedMovie: ["!top-rated-movie", "!topmovie", "!tm", "??"],
            topRatedTV: ["!top-rated-tv", "!toptv", "!tt", "::"],
            popularMovie: ["!popular-movie", "!popmovie", "!pm", ";;"],
            popularTV: ["!popular-tv", "!poptv", "!pt", "++"],
        };

        const skipTitleFilter = Object.values(keywordGroups).flat();

        const shouldFilter = !matchesKeyword(keyword, skipTitleFilter);

        const encodedKeyword = encodeURIComponent(keyword);
        let baseUrlTemplate = null;

        if (matchesKeyword(keyword, keywordGroups.trending)) {
            baseUrlTemplate = (page) => `https://api.themoviedb.org/3/trending/all/week?api_key=9801b6b0548ad57581d111ea690c85c8&include_adult=false&page=${page}`;
        } else if (matchesKeyword(keyword, keywordGroups.topRatedMovie)) {
            baseUrlTemplate = (page) => `https://api.themoviedb.org/3/movie/top_rated?api_key=9801b6b0548ad57581d111ea690c85c8&include_adult=false&page=${page}`;
        } else if (matchesKeyword(keyword, keywordGroups.topRatedTV)) {
            baseUrlTemplate = (page) => `https://api.themoviedb.org/3/tv/top_rated?api_key=9801b6b0548ad57581d111ea690c85c8&include_adult=false&page=${page}`;
        } else if (matchesKeyword(keyword, keywordGroups.popularMovie)) {
            baseUrlTemplate = (page) => `https://api.themoviedb.org/3/movie/popular?api_key=9801b6b0548ad57581d111ea690c85c8&include_adult=false&page=${page}`;
        } else if (matchesKeyword(keyword, keywordGroups.popularTV)) {
            baseUrlTemplate = (page) => `https://api.themoviedb.org/3/tv/popular?api_key=9801b6b0548ad57581d111ea690c85c8&include_adult=false&page=${page}`;
        } else {
            baseUrlTemplate = (page) => `https://api.themoviedb.org/3/search/multi?api_key=9801b6b0548ad57581d111ea690c85c8&query=${encodedKeyword}&include_adult=false&page=${page}`;
        }

        let dataResults = [];

        if (baseUrlTemplate) {
            const pagePromises = Array.from({ length: 5 }, (_, i) =>
                soraFetch(baseUrlTemplate(i + 1)).then(r => r.json())
            );
            const pages = await Promise.all(pagePromises);
            dataResults = pages.flatMap(p => p.results || []);
        }

        if (dataResults.length > 0) {
            transformedResults = transformedResults.concat(
                dataResults
                    .map(result => {
                        if (result.media_type === "movie" || result.title) {
                            return {
                                title: result.title || result.name || result.original_title || result.original_name || "Untitled",
                                image: result.poster_path ? `https://image.tmdb.org/t/p/w500${result.poster_path}` : "",
                                href: `movie/${result.id}`,
                            };
                        } else if (result.media_type === "tv" || result.name) {
                            return {
                                title: result.name || result.title || result.original_name || result.original_title || "Untitled",
                                image: result.poster_path ? `https://image.tmdb.org/t/p/w500${result.poster_path}` : "",
                                href: `tv/${result.id}/1/1`,
                            };
                        }
                    })
                    .filter(Boolean)
                    .filter(result => result.title !== "Overflow")
                    .filter(result => result.title !== "My Marriage Partner Is My Student, a Cocky Troublemaker")
                    .filter(r => !shouldFilter || r.title.toLowerCase().includes(keyword.toLowerCase()))
            );
        }

        console.log("Transformed Results: " + JSON.stringify(transformedResults));
        return JSON.stringify(transformedResults);
    } catch (error) {
        console.log("Fetch error in searchResults: " + error);
        return JSON.stringify([{ title: "Error", image: "", href: "" }]);
    }
}

function matchesKeyword(keyword, commands) {
    const lower = keyword.toLowerCase();
    return commands.some(cmd => lower.startsWith(cmd.toLowerCase()));
}

async function extractDetails(url) {
    try {
        if (String(url).indexOf("vfdiag:") === 0) {
            return JSON.stringify([{ description: decodeURIComponent(String(url).slice(7)), aliases: "Diagnostic", airdate: "N/A" }]);
        }
        if (url.includes('movie')) {
            const match = url.match(/movie\/([^\/]+)/);
            if (!match) throw new Error("Invalid URL format");

            const movieId = match[1];
            const responseText = await soraFetch(`https://api.themoviedb.org/3/movie/${movieId}?api_key=ad301b7cc82ffe19273e55e4d4206885`);
            const data = await responseText.json();

            const transformedResults = [{
                description: data.overview || 'No description available',
                aliases: `Duration: ${data.runtime ? data.runtime + " minutes" : 'Unknown'}`,
                airdate: `Released: ${data.release_date ? data.release_date : 'Unknown'}`
            }];

            return JSON.stringify(transformedResults);
        } else if (url.includes('tv')) {
            const match = url.match(/tv\/([^\/]+)/);
            if (!match) throw new Error("Invalid URL format");

            const showId = match[1];
            const responseText = await soraFetch(`https://api.themoviedb.org/3/tv/${showId}?api_key=ad301b7cc82ffe19273e55e4d4206885`);
            const data = await responseText.json();

            const transformedResults = [{
                description: data.overview || 'No description available',
                aliases: `Duration: ${data.episode_run_time && data.episode_run_time.length ? data.episode_run_time.join(', ') + " minutes" : 'Unknown'}`,
                airdate: `Aired: ${data.first_air_date ? data.first_air_date : 'Unknown'}`
            }];

            console.log(JSON.stringify(transformedResults));
            return JSON.stringify(transformedResults);
        } else {
            throw new Error("Invalid URL format");
        }
    } catch (error) {
        console.log('Details error: ' + error);
        return JSON.stringify([{
            description: 'Error loading description',
            aliases: 'Duration: Unknown',
            airdate: 'Aired/Released: Unknown'
        }]);
    }
}

async function extractEpisodes(url) {
    try {
        if (url.includes('movie')) {
            const match = url.match(/movie\/([^\/]+)/);

            if (!match) throw new Error("Invalid URL format");

            const movieId = match[1];

            const movie = [
                { href: `/movie/${movieId}`, number: 1, title: "Full Movie" }
            ];

            console.log(movie);
            return JSON.stringify(movie);
        } else if (url.includes('tv')) {
            const match = url.match(/tv\/([^\/]+)\/([^\/]+)\/([^\/]+)/);

            if (!match) throw new Error("Invalid URL format");

            const showId = match[1];

            const showResponseText = await soraFetch(`https://api.themoviedb.org/3/tv/${showId}?api_key=ad301b7cc82ffe19273e55e4d4206885`);
            const showData = await showResponseText.json();

            // Parallel season fetches: big shows (One Piece: ~20 seasons) took
            // 40s+ when sequential and bust the 25s step timeout. A 404 season
            // used to abort the whole thing; guard it so one bad season can't
            // kill the list.
            let allEpisodes = [];
            const seasonPromises = (showData.seasons || [])
                .filter(season => season.season_number !== 0)
                .map(async (season) => {
                    const seasonNumber = season.season_number;
                    try {
                        const seasonResponseText = await soraFetch(`https://api.themoviedb.org/3/tv/${showId}/season/${seasonNumber}?api_key=ad301b7cc82ffe19273e55e4d4206885`);
                        const seasonData = await seasonResponseText.json();
                        if (seasonData.episodes && seasonData.episodes.length) {
                            return seasonData.episodes.map(episode => ({
                                href: `/tv/${showId}/${seasonNumber}/${episode.episode_number}`,
                                number: episode.episode_number,
                                title: episode.name || ""
                            }));
                        }
                        return [];
                    } catch (e) {
                        return [];
                    }
                });
            const seasonBatches = await Promise.all(seasonPromises);
            for (const batch of seasonBatches) allEpisodes = allEpisodes.concat(batch);

            console.log(allEpisodes);
            return JSON.stringify(allEpisodes);
        } else {
            throw new Error("Invalid URL format");
        }
    } catch (error) {
        console.log('Fetch error in extractEpisodes: ' + error);
        return JSON.stringify([]);
    }
}

async function extractStreamUrl(ID) {
    const startTime = Date.now();
    VF_TRACE = [];
    let isMovie = ID.includes('movie');
    let tmdbID, seasonNumber = "1", episodeNumber = "1";
    let isSeries = false;

    if (isMovie) {
        tmdbID = ID.replace('/movie/', '').replace('/', '');
    } else if (ID.includes('tv')) {
        const parts = ID.split('/');
        tmdbID = parts[2];
        seasonNumber = parts[3];
        episodeNumber = parts[4];
        isSeries = true;
    } else {
        return JSON.stringify({ streams: [] });
    }

    try {
        const streamResponse = await ilovefeet(tmdbID, isSeries, seasonNumber, episodeNumber, 'm3u8');
        const streams = [];

        if (streamResponse && Array.isArray(streamResponse.streams)) {
            for (const s of streamResponse.streams) {
                streams.push({
                    title: s.title,
                    streamUrl: s.url,
                    headers: {
                        "Referer": "https://vidfast.vc/",
                        "Origin": "https://vidfast.vc"
                    }
                });
            }
        }

        // Never hand a web page to the player (the old "backup" did, which gave
        // "Failed to recognize file format"). No valid stream = say so.
        if (streams.length === 0) {
            return JSON.stringify({
                streams: [],
                subtitles: "",
                error: "vidfast v" + VF_VERSION + ": no playable stream found. " + VF_TRACE.slice(-4).join(" | ")
            });
        }

        const final = {
            streams,
            subtitles: streamResponse ? streamResponse.subtitles || "" : ""
        };

        const endTime = Date.now();
        const elapsed = ((endTime - startTime) / 1000).toFixed(2);
        console.log(`Stream fetched in ${elapsed}s`);
        return JSON.stringify(final);
    } catch (e) {
        console.log("Error in extractStreamUrl: " + e.message);
        return JSON.stringify({
            streams: [],
            subtitles: "",
            error: "vidfast v" + VF_VERSION + ": " + e.message + " | " + VF_TRACE.slice(-4).join(" | ")
        });
    }
}

// Does this link really return a playlist, not a web page / error text?
async function vfCheckStream(url, format) {
    if (format !== 'm3u8' && format !== 'mpd') return { ok: true, why: "not checked (" + format + ")" };
    try {
        const r = await fetchv2(url, {
            "Accept": "*/*",
            "User-Agent": VF_UA,
            "Referer": "https://vidfast.vc/",
            "Origin": "https://vidfast.vc"
        });
        const head = String(await r.text()).replace(/^\uFEFF/, "").trim().slice(0, 400);
        if (format === 'm3u8') {
            if (head.indexOf("#EXTM3U") === 0) return { ok: true, why: "playlist ok" };
        } else if (/^<\?xml|^<MPD/i.test(head)) {
            return { ok: true, why: "manifest ok" };
        }
        const kind = /<html|<!doctype|attention required|cloudflare/i.test(head) ? "web page" : "unexpected text";
        return { ok: false, why: kind + " (HTTP " + (r.status || "?") + "): " + head.replace(/\s+/g, " ").slice(0, 60) };
    } catch (e) {
        return { ok: false, why: "request failed: " + ((e && e.message) || e) };
    }
}

async function vfDebug(target) {
    VF_TRACE = [];
    const lines = ["vidfast module v" + VF_VERSION + " running; testing " + target];
    try {
        const parts = String(target).split('/');
        const isSeries = parts[0] === 'tv';
        const res = await ilovefeet(parts[1], isSeries, parts[2] || "1", parts[3] || "1", 'm3u8');
        lines.push("result: " + ((res && res.streams) ? res.streams.length : 0) + " playable stream(s)");
        for (const s of ((res && res.streams) || [])) lines.push("  ok: " + s.title + " " + String(s.url).slice(0, 90));
    } catch (e) {
        lines.push("FAILED: " + ((e && e.message) || e));
    }
    for (const t of VF_TRACE) lines.push(t);
    return JSON.stringify([{
        title: "vidfast diagnostic - tap to read all " + lines.length + " lines. " + lines[1],
        image: "",
        href: "vfdiag:" + encodeURIComponent(lines.join("\n"))
    }]);
}

async function soraFetch(url, options = { headers: {}, method: 'GET', body: null }) {
    const headers = options.headers || {};
    if (!headers["User-Agent"]) {
        headers["User-Agent"] = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
    }
    try {
        return await fetchv2(url, headers, options.method || 'GET', options.body || null);
    } catch (e) {
        try {
            return await fetch(url, options);
        } catch (error) {
            return null;
        }
    }
}

async function ilovearmpits(m3u8Url) {
    try {
        const headers = {
            "Accept": "*/*",
            "User-Agent": "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Mobile Safari/537.36",
            "Referer": "https://vidfast.vc/",
            "X-Requested-With": "XMLHttpRequest"
        };

        const response = await fetchv2(m3u8Url, headers);
        const playlistContent = await response.text();

        const has4K = playlistContent.includes('RESOLUTION=3840x2160');

        if (!has4K) {
            console.log(`4K Check for ${m3u8Url}: NO`);
            return { available: false, url: null };
        }

        const lines = playlistContent.split('\n');
        let fourKPath = null;
        let fourKCount = 0;

        for (let i = 0; i < lines.length; i++) {
            if (lines[i].includes('RESOLUTION=3840x2160')) {
                fourKCount++;
                if (fourKCount === 2 && i + 1 < lines.length) {
                    fourKPath = lines[i + 1].trim();
                    break;
                }
            }
        }

        if (!fourKPath && fourKCount === 1) {
            for (let i = 0; i < lines.length; i++) {
                if (lines[i].includes('RESOLUTION=3840x2160')) {
                    if (i + 1 < lines.length) {
                        fourKPath = lines[i + 1].trim();
                        break;
                    }
                }
            }
        }

        if (!fourKPath) {
            console.log('4K resolution found but could not extract path');
            return { available: false, url: null };
        }

        let baseUrl = '';
        if (m3u8Url.startsWith('https://')) {
            const afterProtocol = m3u8Url.substring(8);
            const hostEnd = afterProtocol.indexOf('/');
            const host = hostEnd !== -1 ? afterProtocol.substring(0, hostEnd) : afterProtocol;
            baseUrl = 'https://' + host;
        } else if (m3u8Url.startsWith('http://')) {
            const afterProtocol = m3u8Url.substring(7);
            const hostEnd = afterProtocol.indexOf('/');
            const host = hostEnd !== -1 ? afterProtocol.substring(0, hostEnd) : afterProtocol;
            baseUrl = 'http://' + host;
        }

        const full4KUrl = fourKPath.startsWith('http') ? fourKPath : `${baseUrl}${fourKPath}`;

        return { available: true, url: full4KUrl };
    } catch (error) {
        console.log('Error checking 4K availability: ' + error);
        return { available: false, url: null };
    }
}

async function ilovefeet(imdbId, isSeries = false, season = null, episode = null, preferredFormat = null) {
    let baseUrl;
    if (isSeries) {
        baseUrl = `https://vidfast.vc/tv/${imdbId}/${season}/${episode}`;
    } else {
        baseUrl = `https://vidfast.vc/movie/${imdbId}`;
    }

    const headers = {
        "Accept": "*/*",
        "User-Agent": "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Mobile Safari/537.36",
        "Referer": baseUrl,
        "X-Requested-With": "XMLHttpRequest"
    };

    console.log(`Requesting Base URL: ${baseUrl}`);
    const pageResponse = await fetchv2(baseUrl, headers);
    const pageText = await pageResponse.text();

    let match = pageText.match(/\\"(?:en|token)\\":\\"([^"]+)\\"/) ||
        pageText.match(/"(?:en|token)":"([^"]+)"/) ||
        pageText.match(/'(?:en|token)':'([^']+)'/) ||
        pageText.match(/["'](?:en|token)["']:\s*["']([^"']+)["']/);

    vfTrace("page: HTTP " + (pageResponse.status || "?") + ", " + pageText.length + " chars, token " + (match ? "found" : "NOT found"));
    if (!match) {
        vfTrace("page text: " + String(pageText).replace(/\s+/g, " ").slice(0, 400));
        vfTrace("page url: " + baseUrl);
        throw new Error('Could not find data in page (' + pageText.length + ' chars) - vidfast may have changed or blocked the request');
    }
    const rawData = match[1];
    console.log("Raw Data extracted:", rawData);

    const apiUrl = `https://enc-dec.app/api/enc-vidfast?text=${encodeURIComponent(rawData)}&version=1`;
    console.log(`Requesting Decrypt API: ${apiUrl}`);
    const apiResponse = await soraFetch(apiUrl);
    const apiData = await apiResponse.json();
    console.log("API Data from enc-dec.app:", JSON.stringify(apiData));

    vfTrace("enc-dec step 1: status " + apiData.status);
    if (apiData.status !== 200 || !apiData.result) {
        throw new Error('Failed to decrypt data via enc-dec.app API (status ' + apiData.status + ')');
    }

    const apiServers = apiData.result.servers;
    const streamBase = apiData.result.stream;
    const csrfToken = apiData.result.token;

    if (csrfToken) {
        headers["X-CSRF-Token"] = csrfToken;
    }

    console.log(`Requesting Servers URL: ${apiServers}`);
    const serversResponse = await soraFetch(apiServers, { method: 'POST', headers: headers });
    const serversEncrypted = await serversResponse.text();

    const decServersResponse = await soraFetch('https://enc-dec.app/api/dec-vidfast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: serversEncrypted, version: "1" })
    });
    const decServersData = await decServersResponse.json();

    vfTrace("servers: reply " + serversEncrypted.length + " chars, decrypt status " + decServersData.status);
    if (decServersData.status !== 200 || !decServersData.result) {
        throw new Error('Failed to decrypt servers data via enc-dec.app API (status ' + decServersData.status + ')');
    }
    const serverList = decServersData.result;

    if (!serverList || serverList.length === 0) {
        throw new Error('No servers available');
    }

    const testServer = async (serverObj, index) => {
        const server = serverObj.data;
        const apiStream = streamBase + '/' + server;

        try {
            console.log(`Requesting Stream URL for server ${index}: ${apiStream}`);
            const streamResponse = await soraFetch(apiStream, { method: 'POST', headers: headers });
            if (!streamResponse) return null;

            const streamEncrypted = await streamResponse.text();
            if (!streamEncrypted || streamEncrypted.includes("Attention Required") || streamEncrypted.includes("Cloudflare")) {
                return null;
            }

            const decStreamResponse = await soraFetch('https://enc-dec.app/api/dec-vidfast', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text: streamEncrypted, version: "1" })
            });
            if (!decStreamResponse) return null;
            const decStreamData = await decStreamResponse.json();

            if (decStreamData.status !== 200 || !decStreamData.result) {
                return null;
            }

            let data = decStreamData.result;
            if (!data.url) {
                return null;
            }

            const format = data.url.includes('.m3u8') ? 'm3u8' : data.url.includes('.mpd') ? 'mpd' : 'unknown';

            let englishSubtitles = null;
            if (data.tracks && Array.isArray(data.tracks)) {
                const englishTrack = data.tracks.find(track =>
                    track.label && track.label.toLowerCase().includes('english') && track.file
                );
                if (englishTrack) {
                    englishSubtitles = englishTrack.file;
                }
            }

            return {
                name: serverObj.name || `Server ${index}`,
                url: data.url,
                format,
                subtitles: englishSubtitles
            };
        } catch (error) {
            console.log(`Server ${index} failed: ${error.message}`);
            return null;
        }
    };

    const timeout = (ms) => new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), ms));

    // In-app there are no timers, so race the server directly (the app's own
    // overall timeout bounds it); in Node/browser keep the per-server cutoff.
    const raceServer = (serverObj, index) => {
        if (typeof setTimeout !== 'function') return testServer(serverObj, index);
        return Promise.race([testServer(serverObj, index), timeout(4000)]);
    };

    const serverPromises = serverList.map(async (serverObj, index) => {
        try {
            return await raceServer(serverObj, index);
        } catch (e) {
            console.log(`Server ${index} timed out or failed`);
            return null;
        }
    });

    const results = await Promise.all(serverPromises);
    const workingStreams = results.filter(r => r !== null);
    vfTrace(serverList.length + " server(s) listed, " + workingStreams.length + " answered with a link");

    // check every link really is a playlist (drops web pages / Cloudflare pages)
    const checked = await Promise.all(workingStreams.map(async (item) => {
        let streamUrl = item.url;
        if (item.name === 'vFast') {
            const fourKResult = await ilovearmpits(streamUrl);
            if (fourKResult.available && fourKResult.url) {
                streamUrl = fourKResult.url;
            }
        }
        const fmt = streamUrl.includes('.m3u8') ? 'm3u8' : streamUrl.includes('.mpd') ? 'mpd' : 'unknown';
        const chk = await vfCheckStream(streamUrl, fmt);
        vfTrace((chk.ok ? "keep " : "DROP ") + item.name + " [" + fmt + "]: " + chk.why);
        return { item, streamUrl, fmt, ok: chk.ok };
    }));

    // HLS first: MiruShin on Windows cannot play single-file DASH (.mpd)
    const rank = { m3u8: 0, unknown: 1, mpd: 2 };
    const good = checked.filter(c => c.ok).sort((a, b) => rank[a.fmt] - rank[b.fmt]);

    const workingStreamsMapped = [];
    let englishSubs = null;

    for (const c of good) {
        workingStreamsMapped.push({
            title: c.item.name + (c.fmt === 'mpd' ? " (DASH)" : ""),
            url: c.streamUrl
        });
        if (c.item.subtitles && !englishSubs) {
            englishSubs = c.item.subtitles;
        }
    }

    return {
        streams: workingStreamsMapped,
        subtitles: englishSubs
    };
}