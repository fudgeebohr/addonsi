// VixSrc - movies & TV (TMDB search + vixsrc.to player). v1.0.0
// Ported from a CloudStream/Nuvio-style provider to the Sora module format (MiruShin / Sora / Shirox).
//
// SETTINGS ------------------------------------------------------------
var VX_TMDB_KEY = "d038712ef5ae63acc2715c19927901d1";   // free key from themoviedb.org/settings/api
var VX_BASE = "https://vixsrc.to";
var VX_LANG = "it";                              // language flag the site's API expects ("it" or "en")
var VX_SUB_LAYOUT = "list";                      // "list" = [{label,url,headers}] (MiruShin) | "string" = one English link (classic Sora)
// ---------------------------------------------------------------------
var VX_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36";
var VX_HEADERS = { "User-Agent": VX_UA, "Accept": "*/*", "Referer": VX_BASE + "/", "Origin": VX_BASE };
var VX_TRACE = [];
function vxTrace(m) { VX_TRACE.push(String(m).slice(0, 240)); }
var TMDB = "https://api.themoviedb.org/3";

async function vxGet(url, headers) {
    try {
        var r = await fetchv2(url, headers || {}, "GET", null);
        if (!r) return null;
        var t = await r.text();
        vxTrace("GET " + url.replace(/\?.*/, "") + " -> " + (r.status || "?") + ", " + String(t).length + " chars");
        return { status: r.status, text: String(t) };
    } catch (e) {
        vxTrace("GET " + url.replace(/\?.*/, "") + " failed: " + (e && e.message || e));
        return null;
    }
}
async function tmdb(path, extra) {
    var r = await vxGet(TMDB + path + (path.indexOf("?") < 0 ? "?" : "&") + "api_key=" + VX_TMDB_KEY + "&language=en-US" + (extra || ""));
    try { return r ? JSON.parse(r.text) : {}; } catch (e) { return {}; }
}

// ---------- search / details / episodes (TMDB) ----------
async function searchResults(keyword) {
    try {
        keyword = String(keyword || "").trim();
        var dbg = keyword.match(/^!vxdebug(?:\s+(\S+))?$/i);
        if (dbg) return await vxDebug(dbg[1] || "movie/385687");
        var lists = { "!trending": "/trending/all/week", "!popular-movie": "/movie/popular", "!popular-tv": "/tv/popular", "!top-movie": "/movie/top_rated", "!top-tv": "/tv/top_rated" };
        var path = lists[keyword.toLowerCase()];
        var pages = [1, 2, 3].map(function (p) {
            return path ? tmdb(path, "&page=" + p) : tmdb("/search/multi", "&include_adult=false&page=" + p + "&query=" + encodeURIComponent(keyword));
        });
        var res = (await Promise.all(pages)).reduce(function (a, d) { return a.concat(d.results || []); }, []);
        var out = [];
        res.forEach(function (x) {
            var type = x.media_type || (path && path.indexOf("/tv") === 0 ? "tv" : "movie");
            if (type !== "movie" && type !== "tv") return;
            out.push({
                title: x.title || x.name || x.original_title || x.original_name || "Untitled",
                image: x.poster_path ? "https://image.tmdb.org/t/p/w500" + x.poster_path : "",
                href: type === "movie" ? "movie/" + x.id : "tv/" + x.id + "/1/1"
            });
        });
        return JSON.stringify(out);
    } catch (e) {
        return JSON.stringify([{ title: "Error: " + (e && e.message || e), image: "", href: "" }]);
    }
}

async function extractDetails(url) {
    try {
        url = String(url);
        if (url.indexOf("vxdiag:") === 0) return JSON.stringify([{ description: decodeURIComponent(url.slice(7)), aliases: "Diagnostic", airdate: "N/A" }]);
        var m = url.match(/(movie|tv)\/(\d+)/);
        if (!m) throw new Error("bad url");
        var d = await tmdb("/" + m[1] + "/" + m[2]);
        var dur = m[1] === "movie" ? (d.runtime ? d.runtime + " minutes" : "Unknown") : (d.episode_run_time && d.episode_run_time.length ? d.episode_run_time.join(", ") + " minutes" : "Unknown");
        return JSON.stringify([{
            description: d.overview || "No description available",
            aliases: "Duration: " + dur,
            airdate: (m[1] === "movie" ? "Released: " : "Aired: ") + (d.release_date || d.first_air_date || "Unknown")
        }]);
    } catch (e) {
        return JSON.stringify([{ description: "Error loading description", aliases: "Duration: Unknown", airdate: "Unknown" }]);
    }
}

async function extractEpisodes(url) {
    try {
        url = String(url);
        var mv = url.match(/movie\/(\d+)/);
        if (mv) return JSON.stringify([{ href: "/movie/" + mv[1], number: 1, title: "Full Movie" }]);
        var tv = url.match(/tv\/(\d+)/);
        if (!tv) throw new Error("bad url");
        var show = await tmdb("/tv/" + tv[1]);
        var seasons = (show.seasons || []).filter(function (s) { return s.season_number !== 0; });
        var batches = await Promise.all(seasons.map(async function (s) {
            try {
                var sd = await tmdb("/tv/" + tv[1] + "/season/" + s.season_number);
                return (sd.episodes || []).map(function (e) {
                    return { href: "/tv/" + tv[1] + "/" + s.season_number + "/" + e.episode_number, number: e.episode_number, title: "S" + s.season_number + "E" + e.episode_number + (e.name ? " - " + e.name : "") };
                });
            } catch (e) { return []; }
        }));
        return JSON.stringify(batches.reduce(function (a, b) { return a.concat(b); }, []));
    } catch (e) {
        return JSON.stringify([]);
    }
}

// ---------- stream ----------
function vxAbs(uri, base) {
    if (!uri) return "";
    if (/^https?:\/\//i.test(uri)) return uri;
    var origin = (base.match(/^https?:\/\/[^\/]+/i) || [""])[0];
    if (uri.charAt(0) === "/") return origin + uri;
    return base.split("?")[0].replace(/[^\/]*$/, "") + uri;
}
function vxObjectAt(src, start) {
    var depth = 0, quote = "";
    for (var i = start; i < src.length; i++) {
        var ch = src.charAt(i);
        if (quote) { if (ch === "\\") i++; else if (ch === quote) quote = ""; }
        else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === "{") depth++;
        else if (ch === "}") { depth--; if (depth === 0) return src.slice(start, i + 1); }
    }
    return "";
}
function vxLiterals(src) {
    var vals = {}, m;
    var re = /(?:"(\w+)"|'(\w+)'|\b(\w+))\s*:\s*("(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\d+)/g;
    while ((m = re.exec(src)) !== null) {
        var raw = m[4];
        vals[m[1] || m[2] || m[3]] = /^['"]/.test(raw) ? raw.slice(1, -1).replace(/\\(.)/g, "$1") : raw;
    }
    return vals;
}
function vxMaster(html) {
    var a = /\bwindow\.masterPlaylist\s*=\s*\{/.exec(html);
    if (!a) return null;
    var master = vxObjectAt(html, a.index + a[0].length - 1);
    var pm = /(?:\bparams|"params"|'params')\s*:\s*\{/.exec(master);
    if (!pm) return null;
    var block = vxObjectAt(master, pm.index + pm[0].length - 1);
    var params = vxLiterals(block);
    var fields = vxLiterals(master.replace(block, "{}"));
    if (!fields.url || !params.token) return null;
    return { params: params, url: vxAbs(fields.url, VX_BASE).split("#")[0] };
}
function vxBuildUrl(base, params) {
    var q = base.indexOf("?");
    var path = q < 0 ? base : base.slice(0, q);
    var existing = q < 0 ? [] : base.slice(q + 1).split("&").filter(Boolean);
    var keys = Object.keys(params).filter(function (k) { return params[k] !== "" && params[k] != null; });
    var kept = existing.filter(function (p) { return keys.indexOf(p.split("=")[0]) === -1; });
    return path + "?" + kept.concat(keys.map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(params[k]); })).join("&");
}
function vxAttrs(line) {
    var out = {}, src = line.slice(line.indexOf(":") + 1), m;
    var re = /(?:^|,)([A-Z0-9-]+)=("[^"]*"|[^,]*)/g;
    while ((m = re.exec(src)) !== null) {
        var v = m[2] || "";
        if (v.charAt(0) === '"') v = v.slice(1, -1);
        out[m[1]] = v;
    }
    return out;
}
function vxParseMaster(text, masterUrl) {
    var subs = [], best = 0;
    String(text).split(/\r?\n/).forEach(function (raw) {
        var line = raw.trim();
        if (line.indexOf("#EXT-X-MEDIA:") === 0) {
            var a = vxAttrs(line);
            if (a.TYPE === "SUBTITLES" && a.URI) subs.push({ url: vxAbs(a.URI, masterUrl), language: String(a.LANGUAGE || "und").toLowerCase(), name: a.NAME || a.LANGUAGE || "Subtitle" });
        } else if (line.indexOf("#EXT-X-STREAM-INF:") === 0) {
            var r = String(vxAttrs(line).RESOLUTION || "");
            var h = parseInt(r.split("x")[1], 10) || 0;
            if (h > best) best = h;
        }
    });
    return { subs: subs, height: best };
}
async function vxSubtitleFile(url) {
    var r = await vxGet(url, VX_HEADERS);
    var m = r && r.text.match(/(https?:\/\/[^\s#]+\.vtt[^\s#]*)/i);
    return m ? m[1] : "";
}

async function vxResolve(tmdbId, isTv, season, episode) {
    var api = isTv ? VX_BASE + "/api/tv/" + tmdbId + "/" + season + "/" + episode : VX_BASE + "/api/movie/" + tmdbId;
    var r = await vxGet(api + "?lang=" + VX_LANG, VX_HEADERS);
    if (!r) throw new Error("vixsrc API unreachable");
    var data; try { data = JSON.parse(r.text); } catch (e) { throw new Error("vixsrc API gave no JSON: " + r.text.replace(/\s+/g, " ").slice(0, 120)); }
    if (!data || !data.src) throw new Error("vixsrc has no source for this title (" + r.text.slice(0, 80) + ")");
    var page = await vxGet(vxAbs(String(data.src), VX_BASE + "/"), VX_HEADERS);
    if (!page || !page.text) throw new Error("player page empty");
    var info = vxMaster(page.text);
    if (!info) throw new Error("no masterPlaylist in player page (" + page.text.length + " chars): " + page.text.replace(/\s+/g, " ").slice(0, 160));
    var params = info.params;
    if (/canPlayFHD\s*=\s*true/.test(page.text)) params.h = "1";
    var base = info.url.split("?")[0];
    if (!/\.m3u8$/i.test(base)) base = base.replace(/\/$/, "") + ".m3u8";
    var q = info.url.indexOf("?");
    var masterUrl = vxBuildUrl(q < 0 ? base : base + info.url.slice(q), params);

    var mr = await vxGet(masterUrl, VX_HEADERS);
    if (!mr || mr.text.trim().indexOf("#EXTM3U") !== 0) throw new Error("master playlist not a playlist: " + (mr ? mr.text.replace(/\s+/g, " ").slice(0, 120) : "no reply"));
    var parsed = vxParseMaster(mr.text, masterUrl);

    var wanted = /^(eng|en)/i;
    var picks = parsed.subs.filter(function (s) { return wanted.test(s.language) || /english/i.test(s.name); }).slice(0, 3);
    if (!picks.length) picks = parsed.subs.slice(0, 5);
    var tracks = [];
    for (var i = 0; i < picks.length; i++) {
        var file = await vxSubtitleFile(picks[i].url);
        if (file) tracks.push({ label: picks[i].name, url: file, headers: VX_HEADERS });
    }
    return { url: masterUrl, height: parsed.height, subs: tracks };
}

async function extractStreamUrl(ID) {
    VX_TRACE = [];
    try {
        var s = String(ID);
        var isTv = s.indexOf("tv") >= 0 && s.indexOf("movie") < 0;
        var parts = s.split("/").filter(Boolean);
        var id = parts[1], season = parts[2] || "1", episode = parts[3] || "1";
        var r = await vxResolve(id, isTv, season, episode);
        var out = {
            streams: [{ title: "VixSrc" + (r.height ? " " + r.height + "p" : ""), streamUrl: r.url, headers: VX_HEADERS }],
            headers: VX_HEADERS
        };
        if (VX_SUB_LAYOUT === "string") out.subtitles = r.subs.length ? r.subs[0].url : "";
        else out.subtitles = r.subs;
        return JSON.stringify(out);
    } catch (e) {
        return JSON.stringify({ streams: [], subtitles: "", error: "vixsrc: " + (e && e.message || e) + " | " + VX_TRACE.slice(-4).join(" | ") });
    }
}

async function vxDebug(target) {
    VX_TRACE = [];
    var lines = ["vixsrc module v1.0.0; testing " + target];
    if (VX_TMDB_KEY.indexOf("PUT_YOUR") === 0) lines.push("WARNING: TMDB key not set - search/episodes will be empty");
    try {
        var p = target.split("/");
        var r = await vxResolve(p[1], p[0] === "tv", p[2] || "1", p[3] || "1");
        lines.push("OK master: " + r.url.slice(0, 100) + "...", "best height: " + r.height, "subtitle tracks: " + r.subs.length);
    } catch (e) { lines.push("FAILED: " + (e && e.message || e)); }
    VX_TRACE.forEach(function (t) { lines.push(t); });
    return JSON.stringify([{ title: "vixsrc diagnostic - " + lines[1], image: "", href: "vxdiag:" + encodeURIComponent(lines.join("\n")) }]);
}
