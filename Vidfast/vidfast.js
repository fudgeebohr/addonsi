// VidFast (via the PlavioHD service) - movies & TV. v1.0.0
// Port of the CloudStream "SoraStream" plugin (kotlinsyd/plaviohd) to the Sora module format
// (MiruShin / Sora / Shirox). It is a client for the public PlavioHD Stremio-style addon:
//   search/meta : https://meta.plavio.site      (IMDb ids)
//   streams     : https://hd.plavio.site/stream/<movie|series>/<imdb[:S:E]>.json
//   subtitles   : https://subs.plavio.site/subtitles/<movie|series>/<imdb[:S:E]>.json
// Links come from that third-party service, so they can change or disappear at any time.
//
// SETTINGS ------------------------------------------------------------
var SS_ADDON = "https://hd.plavio.site";   // or your own /c/<token> configured link (then SS_SOURCES is ignored)
var SS_SOURCES = ["VidFast"];                       // e.g. ["VidFast"] = ask the service for that one source only; [] = its default mix
var SS_FALLBACK = true;                    // if the chosen source has no links, ask the service's other sources instead
var SS_MAX_STREAMS = 30;                   // how many links to list
var SS_SUB_LAYOUT = "list";                // "list" = [{label,url}] (MiruShin) | "string" = one English link (classic Sora)
// ---------------------------------------------------------------------
var SS_META = "https://meta.plavio.site";
var SS_SUBS = "https://subs.plavio.site";
var SS_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36";
var SS_TRACE = [];
function ssTrace(m) { SS_TRACE.push(String(m).slice(0, 240)); }

async function ssJson(url) {
    try {
        var r = await fetchv2(url, { "User-Agent": SS_UA, "Accept": "application/json" }, "GET", null);
        if (!r) { ssTrace("GET " + url + " -> no reply"); return null; }
        var t = String(await r.text());
        ssTrace("GET " + url.replace(/^https?:\/\//, "").slice(0, 70) + " -> " + (r.status || "?") + ", " + t.length + " chars");
        return JSON.parse(t);
    } catch (e) {
        ssTrace("GET " + url.replace(/^https?:\/\//, "").slice(0, 70) + " failed: " + (e && e.message || e));
        return null;
    }
}
function ssB64Url(str) {
    var bytes = unescape(encodeURIComponent(str)), tbl = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_", out = "";
    for (var i = 0; i < bytes.length; i += 3) {
        var a = bytes.charCodeAt(i), b = bytes.charCodeAt(i + 1), c = bytes.charCodeAt(i + 2), n = (a << 16) | ((b || 0) << 8) | (c || 0);
        out += tbl[(n >> 18) & 63] + tbl[(n >> 12) & 63];
        if (i + 1 < bytes.length) out += tbl[(n >> 6) & 63];
        if (i + 2 < bytes.length) out += tbl[n & 63];
    }
    return out;
}
function ssAddonBase(plain) {
    var base = SS_ADDON.replace(/\/$/, "");
    if (plain || !SS_SOURCES.length || /\/c\//.test(base)) return base;
    return base + "/c/" + ssB64Url('{"providers":[' + SS_SOURCES.map(function (n) { return '"' + n + '"'; }).join(",") + ']}');
}
function ssItem(x, forced) {
    var id = (x.id && /^tt/.test(x.id)) ? x.id : ((x.imdbId && /^tt/.test(x.imdbId)) ? x.imdbId : null);
    var title = x.name && String(x.name).trim();
    if (!id || !title) return null;
    var type = forced || (x.type === "series" ? "series" : "movie");
    return { title: title + (x.year || x.releaseInfo ? " (" + String(x.year || x.releaseInfo).match(/\d{4}/) + ")" : ""), image: x.poster || "", href: type + "/" + id };
}

async function searchResults(keyword) {
    try {
        keyword = String(keyword || "").trim();
        var dbg = keyword.match(/^!ssdebug(?:\s+(\S+))?$/i);
        if (dbg) return await ssDebug(dbg[1] || "movie/tt15398776");
        var cats = {
            "!trending": ["movie/trending-movies", "series/trending-series"],
            "!popular": ["movie/popular-movies", "series/popular-series"],
            "!airing": ["series/airing-today-series"],
            "!acclaimed": ["movie/critically-acclaimed-movies"]
        };
        var out = [], seen = {};
        var list = cats[keyword.toLowerCase()];
        var add = function (it) { if (it && !seen[it.href]) { seen[it.href] = 1; out.push(it); } };
        if (list) {
            var rows = await Promise.all(list.map(function (p) { return ssJson(SS_META + "/catalog/" + p + ".json"); }));
            rows.forEach(function (d, i) {
                var forced = list[i].indexOf("series/") === 0 ? "series" : "movie";
                ((d && d.metas) || []).forEach(function (m) { add(ssItem(m, forced)); });
            });
        } else {
            var d = await ssJson(SS_META + "/search.json?q=" + encodeURIComponent(keyword));
            ((d && d.results) || []).forEach(function (m) { add(ssItem(m)); });
        }
        return JSON.stringify(out);
    } catch (e) {
        return JSON.stringify([{ title: "Error: " + (e && e.message || e), image: "", href: "" }]);
    }
}

async function ssMeta(href) {
    var m = String(href).match(/(movie|series)\/(tt\d+)/);
    if (!m) return null;
    var d = await ssJson(SS_META + "/meta/" + m[1] + "/" + m[2] + ".json");
    return { type: m[1], id: m[2], meta: d && d.meta };
}

async function extractDetails(url) {
    try {
        url = String(url);
        if (url.indexOf("ssdiag:") === 0) return JSON.stringify([{ description: decodeURIComponent(url.slice(7)), aliases: "Diagnostic", airdate: "N/A" }]);
        var r = await ssMeta(url);
        var m = (r && r.meta) || {};
        return JSON.stringify([{
            description: m.description || "No description available",
            aliases: "Duration: " + (m.runtime || "Unknown") + (m.imdbRating ? " | IMDb " + m.imdbRating : ""),
            airdate: (r && r.type === "series" ? "Aired: " : "Released: ") + (m.releaseInfo || "Unknown")
        }]);
    } catch (e) {
        return JSON.stringify([{ description: "Error loading description", aliases: "Duration: Unknown", airdate: "Unknown" }]);
    }
}

async function extractEpisodes(url) {
    try {
        var r = await ssMeta(url);
        if (!r) return JSON.stringify([]);
        if (r.type === "movie") return JSON.stringify([{ href: "movie/" + r.id, number: 1, title: "Full Movie" }]);
        var eps = [];
        ((r.meta && r.meta.videos) || []).forEach(function (v) {
            if (v.season == null || v.episode == null || Number(v.season) === 0) return;
            eps.push({
                href: "series/" + r.id + ":" + v.season + ":" + v.episode, number: Number(v.episode), season: Number(v.season),
                title: "S" + v.season + "E" + v.episode + ((v.title || v.name) ? " - " + (v.title || v.name) : "")
            });
        });
        eps.sort(function (a, b) { return a.season - b.season || a.number - b.number; });
        return JSON.stringify(eps);
    } catch (e) {
        return JSON.stringify([]);
    }
}

function ssQuality(row) {
    var text = [row.name, row.title, row.behaviorHints && row.behaviorHints.filename].join("\n");
    var m = text.match(/(2160|1440|1080|720|480|360|240|144)\s*p/i);
    if (m) return parseInt(m[1], 10);
    return /\b(4k|uhd)\b/i.test(text) ? 2160 : 0;
}
function ssLabel(row, q) {
    var lines = String(row.title || "").split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var first = lines[0];
    var size = null;
    for (var i = 0; i < lines.length && !size; i++) { var m = lines[i].match(/\d+(?:\.\d+)?\s?(?:GB|MB)/); if (m) size = m[0].replace(/\s/g, ""); }
    var base = (row.name && String(row.name).trim()) || first || "Stream";
    if (first && first.length >= 12 && !/·/.test(first) && /[A-Za-z]{3,}/.test(first) && base.indexOf(first) < 0) base = base.split("\n")[0] + " · " + first;
    if (q && base.indexOf(q + "p") < 0) base += " · " + q + "p";
    if (size && base.toLowerCase().indexOf(size.toLowerCase()) < 0) base += " · " + size;
    return base.replace(/\s+/g, " ").slice(0, 120);
}

async function ssResolve(kind, id) {
    var data = await ssJson(ssAddonBase() + "/stream/" + kind + "/" + id + ".json");
    var rows = (data && data.streams) || [];
    var usedFallback = false;
    if (!rows.length && SS_FALLBACK && SS_SOURCES.length && !/\/c\//.test(SS_ADDON)) {
        ssTrace("chosen source " + SS_SOURCES.join("+") + " had 0 links, trying the service's default sources");
        data = await ssJson(ssAddonBase(true) + "/stream/" + kind + "/" + id + ".json");
        rows = (data && data.streams) || [];
        usedFallback = true;
    }
    var seen = {}, out = [];
    rows.forEach(function (row) {
        var link = row && row.url && String(row.url).trim();
        if (!link || !/^https?:\/\//i.test(link) || seen[link]) return;
        seen[link] = 1;
        var hdr = (row.behaviorHints && row.behaviorHints.proxyHeaders && row.behaviorHints.proxyHeaders.request) || {};
        var q = ssQuality(row);
        out.push({ title: ssLabel(row, q), streamUrl: link, headers: hdr, q: q });
    });
    out.sort(function (a, b) { return b.q - a.q; });
    var subs = [];
    var sd = await ssJson(SS_SUBS + "/subtitles/" + kind + "/" + id + ".json");
    ((sd && sd.subtitles) || []).forEach(function (s) {
        if (s && s.url && /^https?:/i.test(s.url)) subs.push({ label: String(s.lang || "Subtitle"), url: s.url, headers: {} });
    });
    subs.sort(function (a, b) { return (/^(en|eng)/i.test(b.label) ? 1 : 0) - (/^(en|eng)/i.test(a.label) ? 1 : 0); });
    return { streams: out.slice(0, SS_MAX_STREAMS), subs: subs, total: rows.length, fallback: usedFallback };
}

async function extractStreamUrl(ID) {
    SS_TRACE = [];
    try {
        var m = String(ID).replace(/^\//, "").match(/^(movie|series)\/(tt\d+(?::\d+:\d+)?)/);
        if (!m) throw new Error("bad link " + ID);
        var r = await ssResolve(m[1], m[2]);
        if (!r.streams.length) throw new Error("the addon returned " + r.total + " link(s), none usable");
        var out = { streams: r.streams.map(function (s) { return { title: s.title, streamUrl: s.streamUrl, headers: s.headers }; }) };
        out.subtitles = SS_SUB_LAYOUT === "string" ? (r.subs[0] ? r.subs[0].url : "") : r.subs;
        return JSON.stringify(out);
    } catch (e) {
        return JSON.stringify({ streams: [], subtitles: "", error: "vidfast: " + (e && e.message || e) + " | " + SS_TRACE.slice(-3).join(" | ") });
    }
}

async function ssDebug(target) {
    SS_TRACE = [];
    var lines = ["vidfast module v1.0.0; testing " + target, "addon: " + ssAddonBase()];
    try {
        var m = target.match(/^(movie|series)\/(tt\d+(?::\d+:\d+)?)/);
        if (!m) throw new Error("use movie/tt1234567 or series/tt1234567:1:1");
        var r = await ssResolve(m[1], m[2]);
        lines.push((r.fallback ? "(fallback to default sources) " : "") + "rows from addon: " + r.total + ", usable: " + r.streams.length + ", subtitle tracks: " + r.subs.length);
        r.streams.slice(0, 8).forEach(function (s) { lines.push("  " + s.title + " | " + s.streamUrl.slice(0, 70)); });
    } catch (e) { lines.push("FAILED: " + (e && e.message || e)); }
    SS_TRACE.forEach(function (t) { lines.push(t); });
    return JSON.stringify([{ title: "vidfast diagnostic - " + lines[2], image: "", href: "ssdiag:" + encodeURIComponent(lines.join("\n")) }]);
}