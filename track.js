// Read a timed track only when YouTube has itself requested it for this video.
// Isolated-world scripts share this binding. No player methods are replaced.
const personalCaptionTrack = (() => {
  let videoId = "";
  let lastUrl = "";
  let controller;
  let cues = [];
  const inspected = new Set();
  let recentTrack = null;

  function reset(id = "") {
    controller?.abort();
    videoId = id;
    lastUrl = "";
    cues = [];
    inspected.clear();
  }

  function parse(body) {
    let events;
    if (body.trimStart().startsWith("{")) {
      events = JSON.parse(body).events;
    } else {
      const doc = new DOMParser().parseFromString(body, "application/xml");
      events = [...doc.querySelectorAll("p[t]")].map(p => ({
        tStartMs: Number(p.getAttribute("t")),
        dDurationMs: Number(p.getAttribute("d")),
        segs: [...p.childNodes].map(n => ({
          utf8: n.textContent,
          tOffsetMs: Number(n.getAttribute?.("t")) || 0
        }))
      }));
    }
    const result = [];
    for (const event of events || []) {
      if (!event.segs?.length || !Number.isFinite(event.tStartMs)) continue;
      const text = event.segs.map(s => s.utf8 || "").join("").replace(/\s+/g, " ").trim();
      if (!text) continue;
      const start = event.tStartMs;
      const end = start + (event.dDurationMs || 2500);
      // Map a word to the offset of the first segment containing that word.
      let raw = "";
      const segments = [];
      for (const seg of event.segs) {
        if (!seg.utf8) continue;
        segments.push({ at: raw.length, offset: seg.tOffsetMs || 0 });
        raw += seg.utf8;
      }
      const timed = segments.some(s => s.offset > 0);
      let segment = 0;
      const words = [...raw.matchAll(/\S+/g)].map(match => {
        while (segments[segment + 1]?.at <= match.index) segment++;
        return { text: match[0], at: start + segments[segment].offset };
      });
      result.push({ start, end, text, words, timed });
    }
    result.sort((a,b) => a.start - b.start);
    return result;
  }

  async function inspect(name) {
    if (!videoId || !name.includes("/api/timedtext?") || inspected.has(name)) return;
    const url = new URL(name);
    if (url.origin !== location.origin || url.pathname !== "/api/timedtext" ||
        url.searchParams.get("v") !== videoId) return;
    inspected.add(name);
    controller?.abort();
    const work = new AbortController();
    controller = work;
    lastUrl = name;
    const language = url.searchParams.get("tlang") || url.searchParams.get("lang") || "";
    if (!/^en(?:-|$)/i.test(language)) {
      cues = [];
      return;
    }
    try {
      const response = await fetch(url, {signal: AbortSignal.any([work.signal, AbortSignal.timeout(6000)])});
      if (!response.ok) return;
      const parsed = parse(await response.text());
      if (!work.signal.aborted && parsed.length) cues = parsed;
    } catch {
      // Empty, expired, or unsupported tracks use the rendered-caption fallback.
    }
  }

  const observer = new PerformanceObserver(list => {
    for (const e of list.getEntries()) {
      if (!e.name.includes("/api/timedtext?") || e.name === lastUrl) continue;
      const url = new URL(e.name);
      if (url.origin !== location.origin || url.pathname !== "/api/timedtext") continue;
      // Long videos can fill the timing buffer before the viewer enables translation.
      recentTrack = { id: url.searchParams.get("v"), name: e.name };
      void inspect(e.name);
    }
  });
  observer.observe({type: "resource"});

  function select(id) {
    if (id === videoId) return;
    reset(id);
    if (!id) return;
    if (recentTrack?.id === id) {
      void inspect(recentTrack.name);
      return;
    }
    const entries = performance.getEntriesByType("resource");
    for (let i = entries.length - 1; i >= 0; i--) {
      const name = entries[i].name;
      if (!name.includes("/api/timedtext?")) continue;
      const url = new URL(name);
      if (url.origin === location.origin && url.searchParams.get("v") === id) {
        void inspect(name);
        break;
      }
    }
  }

  function at(ms) {
    let lo = 0, hi = cues.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (cues[mid].start <= ms) lo = mid + 1;
      else hi = mid;
    }
    const cue = cues[lo - 1];
    return { ready: cues.length > 0 && ms < cues.at(-1).end + 750, cue: cue && ms < cue.end ? cue : null, next: cues[lo] };
  }
  return { select, at };
})();
