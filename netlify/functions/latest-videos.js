/* ============================================================
   Decode Diary — সর্বশেষ ভিডিও (automatic latest videos)
   ------------------------------------------------------------
   Netlify Function: runs on Netlify's server every time the
   homepage asks for it, so new YouTube uploads appear on the
   site WITHOUT redeploying or editing any file.

   How it works:
   1. Fetches the channel's public RSS feed from YouTube
      (no API key needed).
   2. Parses the latest uploads (title, thumbnail, date, link).
   3. Returns them as JSON for the "সর্বশেষ ভিডিও" section.

   Channel: Decode Diary (@DecodeDiaryBD)
   Channel ID below was verified on 2026-12-25 from the channel
   page https://www.youtube.com/@DecodeDiaryBD
   (externalId in the page source) and the RSS feed was tested
   live — it returned the channel's real latest uploads.

   Shorts: the RSS feed has no duration field, but each entry's
   link shows whether it is a Short (youtube.com/shorts/...)
   or a normal video (youtube.com/watch?v=...). We use that to
   prefer long videos: longs come first, Shorts only fill the
   remaining slots and are flagged with isShort:true.
   Note: RSS only carries the latest 15 uploads, so on a week
   with many Shorts, older long videos can fall out of the feed.
   ============================================================ */

const CHANNEL_ID = "UCdReuRlREP_Cv_q5dsNnbDg"; // @DecodeDiaryBD (verified)
const MAX_VIDEOS = 6;
const FEED_URL =
  "https://www.youtube.com/feeds/videos.xml?channel_id=" + CHANNEL_ID;

function decodeEntities(s) {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, function (_, n) {
      return String.fromCharCode(parseInt(n, 10));
    })
    .trim();
}

function pick(block, regex) {
  const m = block.match(regex);
  return m ? decodeEntities(m[1]) : "";
}

function parseFeed(xml) {
  const entries = xml.split("<entry>").slice(1);
  return entries
    .map(function (block) {
      const videoId = pick(block, /<yt:videoId>([^<]+)<\/yt:videoId>/);
      const title = pick(block, /<title>([\s\S]*?)<\/title>/);
      const link = pick(block, /<link rel="alternate" href="([^"]+)"/);
      const published = pick(block, /<published>([^<]+)<\/published>/);
      const thumb = pick(block, /<media:thumbnail url="([^"]+)"/);
      if (!videoId || !title) return null;
      const isShort = link.indexOf("/shorts/") !== -1;
      return {
        videoId: videoId,
        title: title,
        // Normalise to a watch URL so cards open the same way.
        url: "https://www.youtube.com/watch?v=" + videoId,
        thumbnail:
          thumb || "https://i.ytimg.com/vi/" + videoId + "/hqdefault.jpg",
        published: published,
        isShort: isShort,
      };
    })
    .filter(Boolean);
}

exports.handler = async function () {
  try {
    const res = await fetch(FEED_URL, {
      headers: { "User-Agent": "DecodeDiarySite/1.0 (+Netlify Function)" },
    });
    if (!res.ok) throw new Error("YouTube RSS HTTP " + res.status);
    const xml = await res.text();
    const all = parseFeed(xml);
    if (!all.length) throw new Error("No entries in YouTube RSS feed");

    // Prefer long videos; Shorts only fill leftover slots.
    const longs = all.filter(function (v) { return !v.isShort; });
    const shorts = all.filter(function (v) { return v.isShort; });
    const videos = longs.concat(shorts).slice(0, MAX_VIDEOS);

    return {
      statusCode: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        // Browser 15 min, Netlify CDN 30 min: fresh enough for new
        // uploads, without hammering YouTube on every page view.
        "Cache-Control":
          "public, max-age=900, s-maxage=1800, stale-while-revalidate=3600",
      },
      body: JSON.stringify({
        channel: "Decode Diary",
        handle: "@DecodeDiaryBD",
        channelId: CHANNEL_ID,
        fetchedAt: new Date().toISOString(),
        videos: videos,
      }),
    };
  } catch (err) {
    // Frontend falls back to the static article cards on any error.
    return {
      statusCode: 502,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
      body: JSON.stringify({ error: String(err && err.message || err) }),
    };
  }
};
