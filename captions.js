(() => {
  const button = document.createElement("button");
  button.id = "personal-caption-switch";
  button.type = "button";
  const box = document.createElement("div");
  box.id = "personal-caption-box";
  box.hidden = true;
  const source = document.createElement("div");
  source.id = "personal-caption-source";
  source.lang = "en";
  const line = document.createElement("div");
  line.id = "personal-caption-line";
  line.lang = "zh-Hans";
  box.append(source, line);
  const font = new FontFace("PersonalNunito", 'url("' + chrome.runtime.getURL("Nunito.ttf") + '")', {weight: "200 1000"});
  font.load().then(face => document.fonts.add(face)).catch(() => {});

  let player, session, loading = false, epoch = 0, videoId = "", pending;
  let displayed = "", highlighted = -1;
  let draft = "", changedAt = 0, waitingSince = 0, lastCommit = -Infinity, lastSeen = -Infinity;
  let domCandidate = "";
  const cache = new Map();
  const resize = new ResizeObserver(entries => {
    const width = entries[0].contentRect.width;
    box.style.setProperty("--personal-caption-size", Math.min(42, Math.max(16, width * .017)) + "px");
  });

  function label(text, running = false) {
    if (button.textContent !== text) button.textContent = text;
    if (button.dataset.running !== String(running)) button.dataset.running = String(running);
    const pressed = String(Boolean(session));
    if (button.getAttribute("aria-pressed") !== pressed) button.setAttribute("aria-pressed", pressed);
  }

  function clear() {
    box.hidden = true;
    displayed = "";
    highlighted = -1;
    draft = domCandidate = "";
    waitingSince = 0;
    lastSeen = lastCommit = -Infinity;
    if (line.textContent) line.textContent = "";
  }

  function invalidate() {
    epoch++;
    pending = null;
    clear();
  }

  function stop(text = "开启双语") {
    invalidate();
    session?.destroy();
    session = null;
    loading = false;
    button.disabled = false;
    cache.clear();
    personalCaptionTrack.select("");
    player?.classList.remove("personal-caption-active");
    label(text);
  }

  button.addEventListener("click", async () => {
    if (session) return stop();
    if (loading) return;
    if (!globalThis.Translator) return label("需要支持本地翻译的桌面 Chrome");
    const request = ++epoch;
    loading = button.disabled = true;
    label("正在准备英中语言包…");
    try {
      const model = await Translator.create({
        sourceLanguage: "en", targetLanguage: "zh",
        monitor(monitor) {
          monitor.addEventListener("downloadprogress", e => {
            if (request === epoch && loading) label("准备语言包 " + Math.round(e.loaded * 100) + "%");
          });
        }
      });
      if (request !== epoch) return model.destroy();
      session = model;
      loading = button.disabled = false;
      update();
    } catch (err) {
      if (epoch === request) {
        stop("本地翻译未启动，点此重试");
        button.title = String(err.message || err.name);
      }
    }
  });

  // Commit both languages in the same paint. Following a word changes only its decoration.
  function show(text, translation, wordIndex = -1) {
    if (displayed !== text) {
      const fragment = document.createDocumentFragment();
      for (const word of text.split(" ")) {
        if (fragment.childNodes.length) fragment.append(" ");
        const span = document.createElement("span");
        span.textContent = word;
        fragment.append(span);
      }
      source.replaceChildren(fragment);
      line.textContent = translation;
      displayed = text;
      highlighted = -1;
      lastCommit = performance.now();
    }
    if (highlighted !== wordIndex) {
      source.children[highlighted]?.classList.remove("current");
      source.children[wordIndex]?.classList.add("current");
      highlighted = wordIndex;
    }
    if (box.hidden) box.hidden = false;
    if (!player.classList.contains("personal-caption-active")) player.classList.add("personal-caption-active");
  }

  async function translate(text) {
    if (pending || !text || cache.has(text)) return;
    const key = {epoch};
    pending = key;
    try {
      const result = await session.translate(text);
      if (key.epoch !== epoch) return;
      if (!result?.trim()) throw new Error("Empty translation");
      if (cache.size >= 300) cache.delete(cache.keys().next().value);
      cache.set(text, result.trim());
    } catch {
      if (key.epoch === epoch) stop("翻译中断，点此重试");
    } finally {
      if (pending === key) {
        pending = null;
        if (session) update();
      }
    }
  }

  function readScreen() {
    return [...player.querySelectorAll(".ytp-caption-window-container .caption-window")]
      .filter(n => n.getClientRects().length && getComputedStyle(n).visibility !== "hidden")
      .flatMap(n => [...n.querySelectorAll(".ytp-caption-segment")])
      .map(n => n.textContent.trim()).filter(Boolean).join(" ").replace(/\s+/g, " ");
  }

  function fromScreen(now) {
    const text = readScreen();
    if (!text) {
      if (now - lastSeen > 650) clear();
      return;
    }
    lastSeen = now;
    if (text !== draft) {
      draft = text;
      changedAt = now;
      if (!waitingSince) waitingSince = now;
    }
    // Freeze one readable chunk; ignore intermediate word-by-word revisions.
    if (domCandidate && cache.has(domCandidate)) {
      const tail = domCandidate.split(" ").slice(-3).join(" ");
      const stillRelevant = text.includes(domCandidate) || text.includes(tail);
      if (stillRelevant) show(domCandidate, cache.get(domCandidate));
      domCandidate = "";
    }
    if (text === displayed || domCandidate || pending || now - lastCommit < 1600) return;
    if (now - changedAt < 450 && now - waitingSince < 1800) return;
    domCandidate = text;
    waitingSince = 0;
    if (cache.has(text)) {
      show(text, cache.get(text));
      domCandidate = "";
    } else void translate(text);
  }

  function fromTrack(track, ms) {
    domCandidate = "";
    const cue = track.cue;
    if (cue && cache.has(cue.text)) {
      let index = cue.timed ? cue.words.findLastIndex(word => word.at <= ms) : -1;
      if (!cue.timed && cue.words.length) {
        const end = Math.min(cue.end, track.next?.start ?? cue.end);
        index = Math.min(cue.words.length - 1, Math.floor((ms - cue.start) * cue.words.length / Math.max(1, end - cue.start)));
      }
      show(cue.text, cache.get(cue.text), index);
    } else if (cue) {
      void translate(cue.text);
      return;
    } else if (!box.hidden) {
      clear();
    }
    if (track.next && track.next.start - ms < 9000) void translate(track.next.text);
  }

  document.addEventListener("seeking", event => {
    if (session && event.target.tagName === "VIDEO" && player?.contains(event.target)) invalidate();
  }, true);

  function update() {
    const id = location.pathname === "/watch" ? new URLSearchParams(location.search).get("v") : "";
    const next = id ? document.querySelector("#movie_player") : null;
    if (videoId !== id || next !== player) {
      player?.classList.remove("personal-caption-active");
      resize.disconnect();
      if (loading) stop(); else invalidate();
      button.remove();
      box.remove();
      cache.clear();
      videoId = id;
      player = next;
      personalCaptionTrack.select("");
      if (player) resize.observe(player);
    }
    if (!player) return;
    if (button.parentElement !== player) player.append(button);
    if (box.parentElement !== player) player.append(box);
    if (!session) return;
    const off = player.querySelector(".ytp-subtitles-button")?.getAttribute("aria-pressed") === "false";
    const video = player.querySelector("video");
    if (off || player.classList.contains("ad-showing") || video?.seeking) {
      clear();
      label(off ? "请开启英文 CC" : "关闭双语", !off);
      return;
    }
    label("关闭双语", true);
    personalCaptionTrack.select(id);
    const ms = (video?.currentTime || 0) * 1000;
    const track = personalCaptionTrack.at(ms);
    if (track.ready && video) fromTrack(track, ms);
    else fromScreen(performance.now());
  }

  label("开启双语");
  update();
  setInterval(update, 90);
})();
