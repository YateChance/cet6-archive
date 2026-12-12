(function () {
  "use strict";

  const DATA = Array.isArray(window.CET6_LISTENING_DATA) ? window.CET6_LISTENING_DATA : [];
  const STORAGE_KEY = "cet6_listening_studio_v1";

  const defaultState = {
    activeId: DATA[0] ? DATA[0].id : "",
    activeView: "practice",
    theme: "light",
    mode: "exam", // "exam" | "study"
    secFilter: "ALL",
    showStems: false,
    onlyWrong: false,
    playbackRate: 1,
    answers: {},
    submitted: {},
    bookmarkedPapers: {},
    starredQuestions: {},
    manualMistakes: {},
    resolvedMistakes: {},
    transcriptZhVisible: true
  };

  let state = loadState();
  let filteredPapers = DATA.slice();

  // Ephemeral UI / audio state
  let openTranscripts = {}; // key: `${paperId}__${pIdx}` -> bool
  let highlightedParaId = null;
  let loopA = null; // seconds
  let loopB = null; // seconds
  let loopPassageIdx = null;
  let loopParaKey = null; // `${paperId}__${psgIdx}__${paraIdx}`
  let singleParaStopSec = null;
  let isSeeking = false;
  let audioTriedFallback = false;

  // Skills view state
  let activeSkillsTab = "synonyms";
  let fcDeck = [];
  let fcIndex = 0;
  let fcFlipped = false;

  const $ = (id) => document.getElementById(id);

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(defaultState);
      const parsed = JSON.parse(raw);
      return {
        ...structuredClone(defaultState),
        ...parsed,
        answers: parsed.answers || {},
        submitted: parsed.submitted || {},
        bookmarkedPapers: parsed.bookmarkedPapers || {},
        starredQuestions: parsed.starredQuestions || {},
        manualMistakes: parsed.manualMistakes || {},
        resolvedMistakes: parsed.resolvedMistakes || {}
      };
    } catch {
      return structuredClone(defaultState);
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota issues
    }
  }

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function qKey(paperId, qNum) {
    return `${paperId}__${qNum}`;
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "00:00";
    const total = Math.floor(sec);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      el.hidden = true;
    }, 2200);
  }

  function speakText(text) {
    if (!("speechSynthesis" in window)) {
      showToast("当前浏览器不支持语音朗读");
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "en-US";
    utter.rate = 0.92;
    window.speechSynthesis.speak(utter);
  }

  function getActivePaper() {
    return DATA.find((p) => p.id === state.activeId) || DATA[0] || null;
  }

  function getPaperAnswers(paperId) {
    return state.answers[paperId] || {};
  }

  function isPaperSubmitted(paperId) {
    return !!state.submitted[paperId];
  }

  function computePaperScore(paper) {
    const ans = getPaperAnswers(paper.id);
    let answered = 0;
    let correct = 0;
    let secA = 0;
    let secB = 0;
    let secC = 0;
    let weighted = 0;

    paper.questions.forEach((q) => {
      const picked = ans[q.num];
      if (picked) answered++;
      if (picked === q.answer) {
        correct++;
        if (q.section === "A") {
          secA++;
          weighted += 7.1;
        } else if (q.section === "B") {
          secB++;
          weighted += 7.1;
        } else {
          secC++;
          weighted += 14.2;
        }
      }
    });

    return {
      answered,
      correct,
      wrong: answered - correct,
      secA,
      secB,
      secC,
      weighted: Math.round(weighted * 10) / 10,
      accuracy: Math.round((correct / paper.questions.length) * 100)
    };
  }

  function isQuestionMistake(paper, q) {
    const key = qKey(paper.id, q.num);
    if (state.manualMistakes[key]) return true;
    if (state.resolvedMistakes[key]) return false;
    if (!isPaperSubmitted(paper.id)) return false;
    const picked = getPaperAnswers(paper.id)[q.num];
    return picked !== q.answer;
  }

  function getMistakeEntries() {
    const list = [];
    DATA.forEach((paper) => {
      paper.questions.forEach((q) => {
        const key = qKey(paper.id, q.num);
        const wrong = isQuestionMistake(paper, q);
        const starred = !!state.starredQuestions[key];
        if (wrong || starred) {
          list.push({ paper, q, wrong, starred, key });
        }
      });
    });
    return list;
  }

  function getPaperTopicSummary(paper) {
    const firstP = paper.passages[0];
    if (!firstP || !firstP.paragraphs.length) return "真题听力";
    const zh = firstP.paragraphs.map((x) => x.zh).join(" ").slice(0, 34);
    return zh + "…";
  }

  /* ---------------- Theme & Views ---------------- */
  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme);
    $("themeIcon").textContent = state.theme === "dark" ? "☀️" : "🌙";
  }

  function switchView(viewName) {
    state.activeView = viewName;
    saveState();
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
    });
    $("viewPractice").classList.toggle("active", viewName === "practice");
    $("viewMistakes").classList.toggle("active", viewName === "mistakes");
    $("viewSkills").classList.toggle("active", viewName === "skills");
    $("viewStats").classList.toggle("active", viewName === "stats");

    if (viewName === "mistakes") renderMistakesView();
    if (viewName === "skills") renderSkillsView();
    if (viewName === "stats") renderStatsView();
  }

  function updateGlobalCounts() {
    const submittedCount = DATA.filter((p) => isPaperSubmitted(p.id)).length;
    const pct = DATA.length ? Math.round((submittedCount / DATA.length) * 100) : 0;
    $("topProgressFill").style.width = `${pct}%`;
    $("topProgressLabel").textContent = `${submittedCount} / ${DATA.length} 已交卷`;
    $("badgeMistakes").textContent = String(getMistakeEntries().length);
  }

  /* ---------------- Sidebar Filters ---------------- */
  function populateSidebarFilters() {
    const years = [...new Set(DATA.map((p) => p.year))].sort((a, b) => b - a);
    const sel = $("filterYear");
    years.forEach((y) => {
      const opt = document.createElement("option");
      opt.value = String(y);
      opt.textContent = `${y} 年`;
      sel.appendChild(opt);
    });
  }

  function applySidebarFilters() {
    const query = $("searchInput").value.trim().toLowerCase();
    const year = $("filterYear").value;
    const status = $("filterStatus").value;

    const hasFilter = !!(query || year !== "all" || status !== "all");
    $("btnResetFilters").hidden = !hasFilter;

    filteredPapers = DATA.filter((paper) => {
      if (year !== "all" && String(paper.year) !== year) return false;
      const submitted = isPaperSubmitted(paper.id);
      const ansCount = Object.keys(getPaperAnswers(paper.id)).length;
      const score = computePaperScore(paper);

      if (status === "unstarted" && (submitted || ansCount > 0)) return false;
      if (status === "inprogress" && (submitted || ansCount === 0)) return false;
      if (status === "submitted" && !submitted) return false;
      if (status === "hasmistakes" && !(submitted && score.correct < paper.questions.length)) return false;
      if (status === "bookmarked" && !state.bookmarkedPapers[paper.id]) return false;

      if (query) {
        const hay = [
          paper.title,
          paper.id,
          ...paper.passages.flatMap((psg) => psg.paragraphs.map((pr) => `${pr.en} ${pr.zh}`)),
          ...paper.questions.flatMap((q) => [
            q.stemEn,
            q.stemZh,
            ...Object.values(q.options).map((o) => `${o.en} ${o.zh}`)
          ])
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    $("filteredCount").textContent = `显示 ${filteredPapers.length} / ${DATA.length} 套`;
    renderSidebarList();
  }

  function renderSidebarList() {
    const list = $("paperList");
    if (!filteredPapers.length) {
      list.innerHTML = `<div class="empty-box">未找到匹配的真题<br/><small>可尝试清空筛选条件</small></div>`;
      return;
    }

    list.innerHTML = filteredPapers
      .map((paper) => {
        const active = paper.id === state.activeId;
        const submitted = isPaperSubmitted(paper.id);
        const score = computePaperScore(paper);
        const bookmarked = !!state.bookmarkedPapers[paper.id];
        const dur = formatTime((paper.durationMs || 0) / 1000);

        let badgeHtml = `<span class="muted-meta">未作答</span>`;
        if (submitted) {
          const cls = score.accuracy >= 80 ? "" : score.accuracy >= 60 ? "mid" : "low";
          badgeHtml = `<span class="q-score-pill ${cls}">${score.correct}/25 · ${score.weighted}分</span>`;
        } else if (score.answered > 0) {
          badgeHtml = `<span class="muted-meta">已选 ${score.answered}/25</span>`;
        }

        return `
          <button class="q-item ${active ? "active" : ""}" data-paper-id="${esc(paper.id)}">
            <div class="q-item-top">
              <span class="q-session">${paper.year}年${paper.month}月 · ${esc(paper.setLabel)}</span>
              <span class="q-icons">${bookmarked ? "⭐" : ""} ${badgeHtml}</span>
            </div>
            <div class="q-title">${esc(getPaperTopicSummary(paper))}</div>
            <div class="q-sub">
              <span>7 篇 · 25 题</span>
              <span>⏱ ${dur}</span>
            </div>
          </button>
        `;
      })
      .join("");
  }

  /* ---------------- Audio Player ---------------- */
  function loadAudioForPaper(paper, autoplay = false) {
    const audio = $("audioEl");
    audioTriedFallback = false;
    clearABLoop(false);
    audio.src = paper.audioPath;
    audio.playbackRate = Number(state.playbackRate) || 1;
    $("speedSelect").value = String(audio.playbackRate);
    $("btnPlayPause").textContent = "▶ 播放";
    $("timeCurrent").textContent = "00:00";
    $("timeTotal").textContent = formatTime((paper.durationMs || 0) / 1000);
    $("seekRange").value = "0";
    if (autoplay) {
      audio.play().catch(() => {});
    }
  }

  function seekToSeconds(sec, autoplay = true) {
    const audio = $("audioEl");
    if (!Number.isFinite(sec)) return;
    const clamped = Math.max(0, sec);
    const applySeek = () => {
      audio.currentTime = clamped;
      if (autoplay) {
        audio.play().catch(() => {});
      }
    };
    if (audio.readyState >= 1) {
      applySeek();
    } else {
      const onMeta = () => {
        audio.removeEventListener("loadedmetadata", onMeta);
        applySeek();
      };
      audio.addEventListener("loadedmetadata", onMeta);
      audio.load();
    }
  }

  function clearABLoop(updateUI = true) {
    loopA = null;
    loopB = null;
    loopPassageIdx = null;
    loopParaKey = null;
    if (updateUI) renderABStatus();
  }

  function renderABStatus() {
    const btnLoopP = $("btnLoopPassage");
    const btnClear = $("btnClearAB");
    const status = $("abStatusText");

    btnLoopP.classList.toggle("loop-active", loopPassageIdx !== null);
    const hasAB = loopA !== null || loopB !== null;
    btnClear.hidden = !hasAB;

    if (loopA !== null && loopB !== null) {
      if (loopParaKey !== null) {
        status.textContent = `单段复读 (${formatTime(loopA)}–${formatTime(loopB)})`;
      } else if (loopPassageIdx !== null) {
        status.textContent = `循环第 ${loopPassageIdx + 1} 篇 (${formatTime(loopA)}–${formatTime(loopB)})`;
      } else {
        status.textContent = `AB 循环 ${formatTime(loopA)}–${formatTime(loopB)}`;
      }
    } else if (loopA !== null) {
      status.textContent = `A点 ${formatTime(loopA)}（请设 B 点）`;
    } else {
      status.textContent = "";
    }
  }

  function findPlayingPassageIndex(paper, currentSec) {
    const ms = currentSec * 1000;
    for (let i = paper.passages.length - 1; i >= 0; i--) {
      const p = paper.passages[i];
      if (p.startMs != null && ms >= p.startMs - 500) {
        return i;
      }
    }
    return 0;
  }

  function updateNowPlayingHighlights(paper, currentSec) {
    const playingIdx = findPlayingPassageIndex(paper, currentSec);
    document.querySelectorAll(".jump-pill").forEach((pill) => {
      pill.classList.toggle("playing", Number(pill.dataset.psgIdx) === playingIdx);
    });
    document.querySelectorAll(".passage-card").forEach((card) => {
      card.classList.toggle("now-playing", Number(card.dataset.psgIdx) === playingIdx);
    });

    const ms = currentSec * 1000;
    const psg = paper.passages[playingIdx];
    let activeParaDomId = null;
    if (psg && Array.isArray(psg.paragraphs)) {
      for (let idx = 0; idx < psg.paragraphs.length; idx++) {
        const pr = psg.paragraphs[idx];
        if (pr.startMs != null && pr.endMs != null && ms >= pr.startMs && ms <= pr.endMs) {
          activeParaDomId = `para-${paper.id}-${psg.index}-P${idx + 1}`;
          break;
        }
      }
    }
    document.querySelectorAll(".t-para.audio-active").forEach((el) => {
      if (el.id !== activeParaDomId) el.classList.remove("audio-active");
    });
    if (activeParaDomId) {
      const activeEl = document.getElementById(activeParaDomId);
      if (activeEl && !activeEl.classList.contains("audio-active")) {
        activeEl.classList.add("audio-active");
      }
    }
  }

  function setupAudioEvents() {
    const audio = $("audioEl");
    const seek = $("seekRange");

    audio.addEventListener("error", () => {
      const paper = getActivePaper();
      if (paper && !audioTriedFallback && paper.audioRemoteUrl) {
        audioTriedFallback = true;
        audio.src = paper.audioRemoteUrl;
        audio.playbackRate = Number(state.playbackRate) || 1;
        showToast("本地音频未找到，已切换在线音频源");
      }
    });

    audio.addEventListener("loadedmetadata", () => {
      $("timeTotal").textContent = formatTime(audio.duration);
    });

    audio.addEventListener("play", () => {
      $("btnPlayPause").textContent = "⏸ 暂停";
    });

    audio.addEventListener("pause", () => {
      $("btnPlayPause").textContent = "▶ 播放";
    });

    audio.addEventListener("timeupdate", () => {
      const paper = getActivePaper();
      if (!paper) return;
      const dur = audio.duration || (paper.durationMs || 0) / 1000 || 1;
      const cur = audio.currentTime || 0;

      if (loopA !== null && loopB !== null && cur >= loopB) {
        audio.currentTime = loopA;
        return;
      }

      if (singleParaStopSec !== null && cur >= singleParaStopSec) {
        audio.pause();
        singleParaStopSec = null;
        return;
      }

      if (!isSeeking) {
        seek.value = String(Math.round((cur / dur) * 1000));
        $("timeCurrent").textContent = formatTime(cur);
      }
      updateNowPlayingHighlights(paper, cur);
    });

    seek.addEventListener("input", () => {
      isSeeking = true;
      const paper = getActivePaper();
      const dur = audio.duration || (paper ? paper.durationMs / 1000 : 1);
      const preview = (Number(seek.value) / 1000) * dur;
      $("timeCurrent").textContent = formatTime(preview);
    });

    seek.addEventListener("change", () => {
      const paper = getActivePaper();
      const dur = audio.duration || (paper ? paper.durationMs / 1000 : 1);
      const target = (Number(seek.value) / 1000) * dur;
      isSeeking = false;
      singleParaStopSec = null;
      seekToSeconds(target, !audio.paused);
    });
  }

  /* ---------------- Practice Workspace Render ---------------- */
  function selectPaper(paperId, autoplay = false) {
    state.activeId = paperId;
    highlightedParaId = null;
    singleParaStopSec = null;
    saveState();
    const paper = getActivePaper();
    if (!paper) return;
    loadAudioForPaper(paper, autoplay);
    renderSidebarList();
    renderPracticeWorkspace();
  }

  function renderPracticeWorkspace() {
    const paper = getActivePaper();
    if (!paper) return;

    const submitted = isPaperSubmitted(paper.id);
    const showStudy = state.mode === "study" || submitted;

    // Toolbar
    $("examBadge").textContent = `${paper.year}年${paper.month}月 · ${paper.setLabel}`;
    $("examDurationTag").textContent = `⏱ ${formatTime((paper.durationMs || 0) / 1000)}`;
    $("examPdfLink").href = paper.pdfPath;

    $("btnModeExam").classList.toggle("active", state.mode === "exam");
    $("btnModeStudy").classList.toggle("active", state.mode === "study");

    const bmBtn = $("btnBookmarkPaper");
    const isBm = !!state.bookmarkedPapers[paper.id];
    bmBtn.textContent = isBm ? "★ 已收藏" : "☆ 收藏";
    bmBtn.classList.toggle("starred-state", isBm);

    $("btnSubmitPaper").textContent = submitted ? "✓ 已交卷" : "✓ 交卷批改";
    $("btnSubmitPaper").disabled = submitted;

    // Passage jump pills in player dock
    $("passageJumpPills").innerHTML = paper.passages
      .map((psg) => {
        const shortName = psg.labelEn
          .replace("Conversation ", "Conv ")
          .replace("Passage ", "Pass ")
          .replace("Recording ", "Rec ");
        return `<button class="jump-pill" data-psg-idx="${psg.index}" title="跳转到 ${esc(psg.labelZh)}">${esc(shortName)}</button>`;
      })
      .join("");

    // Score banner
    const banner = $("scoreBanner");
    if (submitted) {
      const s = computePaperScore(paper);
      banner.hidden = false;
      banner.innerHTML = `
        <div class="score-main">
          <div>
            <div class="score-big">${s.weighted} <span style="font-size:15px;font-weight:600;color:var(--text-muted)">/ 248.5 分</span></div>
            <div class="score-sub">答对 ${s.correct} / 25 题（正确率 ${s.accuracy}%）</div>
          </div>
          <div class="score-breakdown">
            <span class="score-chip">Section A: <strong>${s.secA}/8</strong> (${(s.secA * 7.1).toFixed(1)}分)</span>
            <span class="score-chip">Section B: <strong>${s.secB}/7</strong> (${(s.secB * 7.1).toFixed(1)}分)</span>
            <span class="score-chip">Section C: <strong>${s.secC}/10</strong> (${(s.secC * 14.2).toFixed(1)}分)</span>
          </div>
        </div>
        <div class="card-actions">
          <button id="btnBannerStudy" class="btn btn-xs btn-outline">📖 展开全部原文精听</button>
          <button id="btnBannerRetry" class="btn btn-xs btn-outline">↺ 重新刷一遍</button>
        </div>
      `;
    } else {
      banner.hidden = true;
    }

    // Answer sheet & controls
    const ans = getPaperAnswers(paper.id);
    $("sheetProgressHint").textContent = `已作答 ${Object.keys(ans).length} / 25`;
    $("toggleShowStems").checked = !!state.showStems;
    $("wrapOnlyWrong").hidden = !submitted;
    $("toggleOnlyWrong").checked = !!state.onlyWrong;

    document.querySelectorAll(".sec-pill").forEach((pill) => {
      pill.classList.toggle("active", pill.dataset.sec === state.secFilter);
    });

    $("answerSheetGrid").innerHTML = paper.questions
      .map((q) => {
        const picked = ans[q.num] || "";
        let cls = "";
        if (submitted) {
          cls = picked === q.answer ? "correct" : "wrong";
        } else if (picked) {
          cls = "answered";
        }
        return `
          <button class="sheet-num ${cls}" data-jump-q="${q.num}" title="跳到第 ${q.num} 题">
            <span>${q.num}</span>
            <small>${picked || "—"}</small>
          </button>
        `;
      })
      .join("");

    // Render Passages
    const visiblePassages = paper.passages.filter(
      (psg) => state.secFilter === "ALL" || psg.section === state.secFilter
    );

    const container = $("passagesContainer");
    const passageHtmls = visiblePassages
      .map((psg) => {
        const psgQuestions = paper.questions.filter((q) => {
          if (q.passageIndex !== psg.index) return false;
          if (submitted && state.onlyWrong && ans[q.num] === q.answer) return false;
          return true;
        });

        if (submitted && state.onlyWrong && psgQuestions.length === 0) {
          return "";
        }

        const tKey = `${paper.id}__${psg.index}`;
        const transcriptOpen =
          openTranscripts[tKey] !== undefined ? openTranscripts[tKey] : state.mode === "study";
        const isLoopingThis = loopPassageIdx === psg.index;
        const timeRange =
          psg.startMs != null && psg.endMs != null
            ? `${formatTime(psg.startMs / 1000)} – ${formatTime(psg.endMs / 1000)}`
            : "";

        const parasHtml = psg.paragraphs
          .map((pr, idx) => {
            const pShort = `P${idx + 1}`;
            const isLoc = highlightedParaId === `${psg.index}__${pr.id}` || highlightedParaId === `${psg.index}__${pShort}`;
            const spkHtml = pr.speaker
              ? `<span class="spk-pill spk-${esc(pr.speaker)}">${pr.speaker === "M" ? "男 M" : "女 W"}</span>`
              : "";
            const hasTiming = pr.startMs != null && pr.endMs != null;
            const paraKey = `${paper.id}__${psg.index}__${idx}`;
            const isLoopingPara = loopParaKey === paraKey;
            const timeLabel = hasTiming ? formatTime(pr.startMs / 1000) : "";
            return `
              <div id="para-${esc(paper.id)}-${psg.index}-${pShort}" class="t-para ${isLoc ? "located" : ""}">
                <div class="t-para-top">
                  <div class="t-para-meta">
                    <span class="p-num">${pShort}</span>
                    ${spkHtml}
                  </div>
                  <div class="t-para-actions">
                    <button class="btn btn-xs btn-outline btn-play-para" data-psg-idx="${psg.index}" data-para-idx="${idx}" title="播放此段听力原声">
                      ▶ 听原声${timeLabel ? ` ${timeLabel}` : ""}
                    </button>
                    <button class="btn btn-xs btn-outline btn-loop-para ${isLoopingPara ? "loop-active" : ""}" data-psg-idx="${psg.index}" data-para-idx="${idx}" title="单段循环复读此段听力原声">
                      🔁 复读
                    </button>
                  </div>
                </div>
                <p class="t-en">${esc(pr.en)}</p>
                ${state.transcriptZhVisible ? `<p class="t-zh">${esc(pr.zh)}</p>` : ""}
              </div>
            `;
          })
          .join("");

        const questionsHtml = psgQuestions
          .map((q) => renderQuestionBlock(paper, q, ans[q.num] || "", submitted, showStudy))
          .join("");

        return `
          <article class="card passage-card" data-psg-idx="${psg.index}">
            <div class="passage-head">
              <div class="passage-title-row">
                <span class="sec-badge">Section ${esc(psg.section)}</span>
                <h2 class="passage-title">${esc(psg.labelZh)}（第 ${psg.qStart}–${psg.qEnd} 题）</h2>
                ${timeRange ? `<span class="passage-time">${timeRange}</span>` : ""}
              </div>
              <div class="passage-actions">
                <button class="btn btn-xs btn-outline btn-play-psg" data-psg-idx="${psg.index}">▶ 播放本篇</button>
                <button class="btn btn-xs btn-outline btn-loop-psg ${isLoopingThis ? "loop-active" : ""}" data-psg-idx="${psg.index}">🔁 循环</button>
                <button class="btn btn-xs btn-outline btn-toggle-transcript" data-psg-idx="${psg.index}">
                  ${transcriptOpen ? "▾ 收起原文" : "▸ 查看原文"}
                </button>
              </div>
            </div>

            ${
              transcriptOpen
                ? `<div class="transcript-box">
                    <div class="transcript-toolbar">
                      <span class="muted-meta">录音全文对照（共 ${psg.paragraphs.length} 段）</span>
                      <label class="toggle-chip">
                        <input class="chk-zh-visible" type="checkbox" ${state.transcriptZhVisible ? "checked" : ""} />
                        <span>显示中文译文</span>
                      </label>
                    </div>
                    <div class="transcript-paras">${parasHtml}</div>
                  </div>`
                : ""
            }

            <div class="questions-stack">${questionsHtml}</div>
          </article>
        `;
      })
      .filter(Boolean);

    container.innerHTML = passageHtmls.length
      ? passageHtmls.join("")
      : `<div class="card empty-box">当前筛选下没有错题，太棒了！🎉</div>`;
  }

  function renderQuestionBlock(paper, q, picked, submitted, showStudy) {
    const key = qKey(paper.id, q.num);
    const starred = !!state.starredQuestions[key];
    const isMistake = isQuestionMistake(paper, q);
    const showExp = submitted || state.mode === "study";
    const showStem = showExp || state.showStems;
    const isCorrect = picked === q.answer;

    let cardCls = "";
    if (submitted) {
      cardCls = isCorrect ? "q-correct" : "q-wrong";
    }

    let resultBadge = "";
    if (submitted) {
      resultBadge = isCorrect
        ? `<span class="q-result-badge ok">✓ 正确 (${q.answer})</span>`
        : `<span class="q-result-badge bad">✗ 错选 ${picked || "未选"} · 正解 ${q.answer}</span>`;
    }

    const optionsHtml = ["A", "B", "C", "D"]
      .map((ltr) => {
        const opt = q.options[ltr];
        let cls = "";
        if (showExp) {
          if (ltr === q.answer) cls = "opt-correct";
          else if (picked === ltr && picked !== q.answer) cls = "opt-wrong";
        } else if (picked === ltr) {
          cls = "selected";
        }
        return `
          <button class="opt-btn ${cls}" data-q-num="${q.num}" data-opt="${ltr}">
            <span class="opt-letter">${ltr}</span>
            <span class="opt-text-wrap">
              <span class="opt-en">${esc(opt.en)}</span>
              ${showExp && opt.zh ? `<span class="opt-zh">${esc(opt.zh)}</span>` : ""}
            </span>
          </button>
        `;
      })
      .join("");

    const expHtml = showExp
      ? `
        <div class="q-explanation">
          <div class="exp-row">
            <span class="exp-tag">答案</span>
            <div class="exp-content">
              <strong>${esc(q.answer)}</strong> · ${esc(q.options[q.answer].en)}
            </div>
          </div>
          <div class="exp-row">
            <span class="exp-tag">定位</span>
            <div class="exp-content">
              ${
                q.locate && q.locate.pRef
                  ? `<button class="locate-pill" data-locate-psg="${q.passageIndex}" data-locate-pref="${esc(q.locate.pRef)}" title="点击打开原文并高亮定位句">${esc(q.locate.pRef)}</button>`
                  : ""
              }
              <span class="muted-meta">点击段落标签可在上方原文高亮定位</span>
              ${q.locate && q.locate.en ? `<p class="locate-en">${esc(q.locate.en)}</p>` : ""}
              ${q.locate && q.locate.zh ? `<p class="locate-zh">${esc(q.locate.zh)}</p>` : ""}
            </div>
          </div>
          ${
            q.signal
              ? `<div class="exp-row">
                  <span class="exp-tag">信号</span>
                  <div class="exp-content">${esc(q.signal)}</div>
                </div>`
              : ""
          }
          ${
            q.synonyms && q.synonyms.length
              ? `<div class="exp-row">
                  <span class="exp-tag">替换</span>
                  <div class="exp-content">
                    <ul class="syn-list">
                      ${q.synonyms
                        .map(
                          (s) => `
                        <li class="syn-item">
                          <span class="syn-heard">${esc(s.heard)}</span>
                          <span>↔</span>
                          <span class="syn-opt">${esc(s.option)}</span>
                          ${s.why ? `<span class="syn-why">${esc(s.why)}</span>` : ""}
                        </li>`
                        )
                        .join("")}
                    </ul>
                  </div>
                </div>`
              : ""
          }
          ${
            q.distractors && q.distractors.length
              ? `<div class="exp-row">
                  <span class="exp-tag">排除</span>
                  <div class="exp-content">
                    <ul class="trap-list">
                      ${q.distractors
                        .map(
                          (d) => `
                        <li class="trap-item">
                          <div class="trap-head">
                            <strong>${esc(d.letter)})</strong>
                            ${d.flag ? `<span class="trap-flag">${esc(d.flag)}</span>` : ""}
                          </div>
                          <div class="trap-reason">${esc(d.reason)}</div>
                        </li>`
                        )
                        .join("")}
                    </ul>
                  </div>
                </div>`
              : ""
          }
        </div>
      `
      : "";

    return `
      <div id="question-${q.num}" class="q-block ${cardCls}">
        <div class="q-block-head">
          <div class="q-block-left">
            <span class="q-num-badge">Q${q.num}</span>
            ${showExp && q.qtype ? `<span class="qtype-tag">${esc(q.qtype)}</span>` : ""}
            ${resultBadge}
          </div>
          <div class="q-block-right">
            ${
              q.startMs != null
                ? `<button class="btn btn-xs btn-outline btn-seek-q" data-seek-ms="${q.startMs}" title="跳转到第 ${q.num} 题提问录音 (${formatTime(q.startMs / 1000)})">🔊 ${formatTime(q.startMs / 1000)}</button>`
                : ""
            }
            <button class="btn btn-xs btn-outline btn-star-q ${starred ? "starred-state" : ""}" data-q-num="${q.num}" title="收藏本题">
              ${starred ? "★ 已藏" : "☆ 收藏"}
            </button>
            <button class="btn btn-xs btn-outline btn-mistake-q ${isMistake ? "active-state" : ""}" data-q-num="${q.num}" title="加入或移出错题本">
              ${isMistake ? "📌 错题中" : "📌 记错题"}
            </button>
          </div>
        </div>

        ${
          showStem
            ? `<div class="q-stem-box">
                <p class="q-stem-en">${esc(q.stemEn)}</p>
                ${showExp && q.stemZh ? `<p class="q-stem-zh">${esc(q.stemZh)}</p>` : ""}
              </div>`
            : `<p class="q-stem-hidden-hint">（模拟真题试卷：问题音频提问，暂不显示题干；可点击上方「显示题干」或切换到「精听解析」）</p>`
        }

        <div class="options-grid">${optionsHtml}</div>
        ${expHtml}
      </div>
    `;
  }

  /* ---------------- Mistakes View ---------------- */
  function populateMistakeFilters() {
    const types = [...new Set(DATA.flatMap((p) => p.questions.map((q) => q.qtype).filter(Boolean)))];
    const sel = $("mistakeQTypeFilter");
    sel.innerHTML = `<option value="all">全部题型</option>`;
    types.forEach((t) => {
      const opt = document.createElement("option");
      opt.value = t;
      opt.textContent = t;
      sel.appendChild(opt);
    });
  }

  function renderMistakesView() {
    const srcFilter = $("mistakeSourceFilter").value;
    const secFilter = $("mistakeSectionFilter").value;
    const qtFilter = $("mistakeQTypeFilter").value;

    const entries = getMistakeEntries().filter((e) => {
      if (srcFilter === "wrong" && !e.wrong) return false;
      if (srcFilter === "starred" && !e.starred) return false;
      if (secFilter !== "all" && e.q.section !== secFilter) return false;
      if (qtFilter !== "all" && e.q.qtype !== qtFilter) return false;
      return true;
    });

    const wrap = $("mistakesList");
    if (!entries.length) {
      wrap.innerHTML = `<div class="card empty-box">暂无符合条件的错题或收藏题。<br/><small>在真题练习交卷后，错题会自动出现在这里。</small></div>`;
      return;
    }

    wrap.innerHTML = entries
      .map(({ paper, q, wrong, starred }) => {
        const picked = getPaperAnswers(paper.id)[q.num];
        return `
          <article class="card">
            <div class="mistake-card-meta">
              <div class="q-block-left">
                <span class="exam-badge">${paper.year}年${paper.month}月 · ${esc(paper.setLabel)}</span>
                <span class="q-num-badge">Q${q.num}</span>
                ${q.qtype ? `<span class="qtype-tag">${esc(q.qtype)}</span>` : ""}
                ${wrong ? `<span class="q-result-badge bad">错题${picked ? `（曾选 ${picked}）` : ""}</span>` : ""}
                ${starred ? `<span class="q-result-badge ok">★ 已收藏</span>` : ""}
              </div>
              <div class="card-actions">
                <button class="btn btn-xs btn-outline btn-jump-paper-q" data-paper-id="${esc(paper.id)}" data-q-num="${q.num}">🎧 回真题精听</button>
                ${
                  wrong
                    ? `<button class="btn btn-xs btn-outline btn-resolve-mistake" data-paper-id="${esc(paper.id)}" data-q-num="${q.num}">✓ 移出错题本</button>`
                    : ""
                }
              </div>
            </div>
            <div class="q-stem-box">
              <p class="q-stem-en">${esc(q.stemEn)}</p>
              <p class="q-stem-zh">${esc(q.stemZh)}</p>
            </div>
            <div class="options-grid">
              ${["A", "B", "C", "D"]
                .map((ltr) => {
                  const opt = q.options[ltr];
                  const cls = ltr === q.answer ? "opt-correct" : picked === ltr ? "opt-wrong" : "";
                  return `
                    <div class="opt-btn ${cls}" style="cursor:default;">
                      <span class="opt-letter">${ltr}</span>
                      <span class="opt-text-wrap">
                        <span class="opt-en">${esc(opt.en)}</span>
                        ${opt.zh ? `<span class="opt-zh">${esc(opt.zh)}</span>` : ""}
                      </span>
                    </div>
                  `;
                })
                .join("")}
            </div>
            <div class="q-explanation">
              ${
                q.locate && q.locate.en
                  ? `<div class="exp-row"><span class="exp-tag">定位</span><div class="exp-content"><p class="locate-en" style="margin-top:0;">${esc(q.locate.en)}</p><p class="locate-zh">${esc(q.locate.zh)}</p></div></div>`
                  : ""
              }
              ${q.signal ? `<div class="exp-row"><span class="exp-tag">信号</span><div class="exp-content">${esc(q.signal)}</div></div>` : ""}
            </div>
          </article>
        `;
      })
      .join("");
  }

  /* ---------------- Skills & Synonyms View ---------------- */
  function getAllSynonyms() {
    const items = [];
    DATA.forEach((paper) => {
      paper.questions.forEach((q) => {
        (q.synonyms || []).forEach((s) => {
          if (s.heard && s.option) {
            items.push({
              paperId: paper.id,
              paperLabel: `${paper.year}-${paper.month} ${paper.setLabel}`,
              qNum: q.num,
              section: q.section,
              heard: s.heard,
              option: s.option,
              why: s.why || ""
            });
          }
        });
      });
    });
    return items;
  }

  function renderSkillsView() {
    document.querySelectorAll("[data-skills-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.skillsTab === activeSkillsTab);
    });
    $("skillsSynonymsPanel").hidden = activeSkillsTab !== "synonyms";
    $("skillsFlashcardPanel").hidden = activeSkillsTab !== "flashcard";
    $("skillsGuidePanel").hidden = activeSkillsTab !== "guide";

    if (activeSkillsTab === "synonyms") renderSynonymsList();
    if (activeSkillsTab === "flashcard") renderFlashcard();
  }

  function renderSynonymsList() {
    const q = $("synSearchInput").value.trim().toLowerCase();
    const sec = $("synSectionFilter").value;
    const all = getAllSynonyms().filter((it) => {
      if (sec !== "all" && it.section !== sec) return false;
      if (q && !`${it.heard} ${it.option} ${it.why} ${it.paperLabel}`.toLowerCase().includes(q)) return false;
      return true;
    });

    $("synCountLabel").textContent = `共 ${all.length} 组替换`;
    const grid = $("synonymGrid");
    if (!all.length) {
      grid.innerHTML = `<div class="card empty-box">未找到匹配的同义替换词条</div>`;
      return;
    }

    grid.innerHTML = all
      .slice(0, 180)
      .map(
        (it) => `
        <article class="card syn-card">
          <div class="syn-card-top">
            <span>${esc(it.paperLabel)} · Q${it.qNum} (Section ${esc(it.section)})</span>
            <button class="btn btn-xs btn-ghost btn-speak-syn" data-speak="${esc(it.heard + '. ' + it.option)}">🔊</button>
          </div>
          <div class="syn-card-pair">
            <span class="syn-heard">听：${esc(it.heard)}</span>
            <span class="syn-opt">选：${esc(it.option)}</span>
          </div>
          ${it.why ? `<div class="syn-card-why">${esc(it.why)}</div>` : ""}
        </article>
      `
      )
      .join("");
  }

  function rebuildFlashcardDeck(shuffle = false) {
    const sec = $("fcSectionFilter").value;
    fcDeck = getAllSynonyms().filter((it) => sec === "all" || it.section === sec);
    if (shuffle) {
      for (let i = fcDeck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [fcDeck[i], fcDeck[j]] = [fcDeck[j], fcDeck[i]];
      }
    }
    fcIndex = 0;
    fcFlipped = false;
    renderFlashcard();
  }

  function renderFlashcard() {
    if (!fcDeck.length) rebuildFlashcardDeck(false);
    if (!fcDeck.length) {
      $("fcCounter").textContent = "0 / 0";
      $("fcFront").innerHTML = `<span class="muted-meta">暂无闪卡数据</span>`;
      return;
    }
    const card = fcDeck[fcIndex];
    $("fcCounter").textContent = `${fcIndex + 1} / ${fcDeck.length} · ${card.paperLabel} Q${card.qNum}`;
    $("fcFront").innerHTML = fcFlipped
      ? `
        <div class="fc-main">${esc(card.heard)}</div>
        <div class="fc-answer">↔ ${esc(card.option)}</div>
        ${card.why ? `<div class="fc-why">${esc(card.why)}</div>` : ""}
      `
      : `
        <span class="sec-badge">听到录音原词（Section ${esc(card.section)}）</span>
        <div class="fc-main">${esc(card.heard)}</div>
      `;
  }

  /* ---------------- Stats View ---------------- */
  function renderStatsView() {
    const submittedPapers = DATA.filter((p) => isPaperSubmitted(p.id));
    let totalQ = 0;
    let totalRight = 0;
    const secTotals = { A: [0, 0], B: [0, 0], C: [0, 0] };
    const qtTotals = {};

    submittedPapers.forEach((p) => {
      const ans = getPaperAnswers(p.id);
      p.questions.forEach((q) => {
        const ok = ans[q.num] === q.answer;
        totalQ++;
        if (ok) totalRight++;
        secTotals[q.section][1]++;
        if (ok) secTotals[q.section][0]++;
        if (q.qtype) {
          if (!qtTotals[q.qtype]) qtTotals[q.qtype] = [0, 0];
          qtTotals[q.qtype][1]++;
          if (ok) qtTotals[q.qtype][0]++;
        }
      });
    });

    const avgWeighted = submittedPapers.length
      ? (
          submittedPapers.reduce((acc, p) => acc + computePaperScore(p).weighted, 0) /
          submittedPapers.length
        ).toFixed(1)
      : "—";
    const overallAcc = totalQ ? Math.round((totalRight / totalQ) * 100) + "%" : "—";

    $("statsOverviewGrid").innerHTML = `
      <div class="card stat-card">
        <span class="stat-val">${submittedPapers.length} / ${DATA.length}</span>
        <span class="stat-lbl">已交卷套数</span>
      </div>
      <div class="card stat-card">
        <span class="stat-val">${overallAcc}</span>
        <span class="stat-lbl">总计正确率 (${totalRight}/${totalQ})</span>
      </div>
      <div class="card stat-card">
        <span class="stat-val">${avgWeighted}</span>
        <span class="stat-lbl">平均预估标准分（满分 248.5）</span>
      </div>
      <div class="card stat-card">
        <span class="stat-val">${getMistakeEntries().length}</span>
        <span class="stat-lbl">错题与收藏待复习数</span>
      </div>
    `;

    const secNames = {
      A: "Section A · 长对话 (7.1分/题)",
      B: "Section B · 听力篇章 (7.1分/题)",
      C: "Section C · 讲座/讲话 (14.2分/题)"
    };
    $("statsSectionBars").innerHTML = ["A", "B", "C"]
      .map((s) => {
        const [ok, tot] = secTotals[s];
        const pct = tot ? Math.round((ok / tot) * 100) : 0;
        return `
          <div class="bar-row">
            <div class="bar-head">
              <span>${secNames[s]}</span>
              <span>${tot ? `${ok}/${tot} (${pct}%)` : "暂无作答"}</span>
            </div>
            <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
          </div>
        `;
      })
      .join("");

    const qtEntries = Object.entries(qtTotals).sort((a, b) => b[1][1] - a[1][1]);
    $("statsQTypeBars").innerHTML = qtEntries.length
      ? qtEntries
          .map(([qt, [ok, tot]]) => {
            const pct = Math.round((ok / tot) * 100);
            return `
              <div class="bar-row">
                <div class="bar-head">
                  <span>${esc(qt)}</span>
                  <span>${ok}/${tot} (${pct}%)</span>
                </div>
                <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
              </div>
            `;
          })
          .join("")
      : `<div class="empty-box">交卷至少一套真题后自动生成各题型正确率分析</div>`;

    $("statsTableWrap").innerHTML = `
      <table class="stats-table">
        <thead>
          <tr>
            <th>试卷</th>
            <th>状态</th>
            <th>正确题数</th>
            <th>Section A/B/C</th>
            <th>预估标准分</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          ${DATA.map((p) => {
            const sub = isPaperSubmitted(p.id);
            const s = computePaperScore(p);
            return `
              <tr>
                <td><strong>${p.year}年${p.month}月 · ${esc(p.setLabel)}</strong></td>
                <td>${sub ? "✓ 已交卷" : s.answered ? `作答中 (${s.answered}/25)` : "未开始"}</td>
                <td>${sub ? `${s.correct} / 25 (${s.accuracy}%)` : "—"}</td>
                <td>${sub ? `${s.secA}/8 · ${s.secB}/7 · ${s.secC}/10` : "—"}</td>
                <td>${sub ? `<strong>${s.weighted}</strong> / 248.5` : "—"}</td>
                <td><button class="btn btn-xs btn-outline btn-open-paper" data-paper-id="${esc(p.id)}">打开练习</button></td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    `;
  }

  /* ---------------- Event Binding ---------------- */
  function bindEvents() {
    // Nav tabs
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    // Theme & Random & Mobile Sidebar
    $("btnTheme").addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      saveState();
      applyTheme();
    });

    $("btnRandom").addEventListener("click", () => {
      const pool = DATA.filter((p) => !isPaperSubmitted(p.id));
      const candidates = pool.length ? pool : DATA;
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      if (pick) {
        switchView("practice");
        selectPaper(pick.id, false);
        showToast(`已切换至 ${pick.year}年${pick.month}月 · ${pick.setLabel}`);
      }
    });

    const toggleSidebar = (open) => {
      $("sidebar").classList.toggle("open", open);
      $("sidebarBackdrop").classList.toggle("open", open);
    };
    $("btnToggleSidebar").addEventListener("click", () => toggleSidebar(true));
    $("sidebarBackdrop").addEventListener("click", () => toggleSidebar(false));

    // Sidebar filters
    $("searchInput").addEventListener("input", applySidebarFilters);
    $("filterYear").addEventListener("change", applySidebarFilters);
    $("filterStatus").addEventListener("change", applySidebarFilters);
    $("btnResetFilters").addEventListener("click", () => {
      $("searchInput").value = "";
      $("filterYear").value = "all";
      $("filterStatus").value = "all";
      applySidebarFilters();
    });

    $("paperList").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-paper-id]");
      if (!btn) return;
      selectPaper(btn.dataset.paperId, false);
      toggleSidebar(false);
    });

    // Exam toolbar
    $("btnModeExam").addEventListener("click", () => {
      state.mode = "exam";
      saveState();
      renderPracticeWorkspace();
    });
    $("btnModeStudy").addEventListener("click", () => {
      state.mode = "study";
      saveState();
      renderPracticeWorkspace();
    });

    $("btnBookmarkPaper").addEventListener("click", () => {
      const p = getActivePaper();
      if (!p) return;
      if (state.bookmarkedPapers[p.id]) delete state.bookmarkedPapers[p.id];
      else state.bookmarkedPapers[p.id] = true;
      saveState();
      renderSidebarList();
      renderPracticeWorkspace();
    });

    $("btnResetPaper").addEventListener("click", () => {
      const p = getActivePaper();
      if (!p) return;
      delete state.answers[p.id];
      delete state.submitted[p.id];
      state.onlyWrong = false;
      saveState();
      updateGlobalCounts();
      renderSidebarList();
      renderPracticeWorkspace();
      showToast("已重置本套作答记录");
    });

    $("btnSubmitPaper").addEventListener("click", () => {
      const p = getActivePaper();
      if (!p) return;
      const ansCount = Object.keys(getPaperAnswers(p.id)).length;
      if (ansCount < 25 && !confirm(`当前已作答 ${ansCount} / 25 题，确定现在交卷批改吗？`)) {
        return;
      }
      state.submitted[p.id] = true;
      // Clear previous manual resolves for newly wrong items
      p.questions.forEach((q) => {
        if (getPaperAnswers(p.id)[q.num] !== q.answer) {
          delete state.resolvedMistakes[qKey(p.id, q.num)];
        }
      });
      saveState();
      updateGlobalCounts();
      renderSidebarList();
      renderPracticeWorkspace();
      const s = computePaperScore(p);
      showToast(`批改完成：答对 ${s.correct}/25 题，预估 ${s.weighted} 分`);
    });

    // Player controls
    $("btnPlayPause").addEventListener("click", () => {
      const audio = $("audioEl");
      singleParaStopSec = null;
      if (audio.paused) audio.play().catch(() => {});
      else audio.pause();
    });
    $("btnRewind5").addEventListener("click", () => {
      const audio = $("audioEl");
      singleParaStopSec = null;
      seekToSeconds((audio.currentTime || 0) - 5, !audio.paused);
    });
    $("btnForward5").addEventListener("click", () => {
      const audio = $("audioEl");
      singleParaStopSec = null;
      seekToSeconds((audio.currentTime || 0) + 5, !audio.paused);
    });
    $("speedSelect").addEventListener("change", (e) => {
      const rate = Number(e.target.value) || 1;
      state.playbackRate = rate;
      $("audioEl").playbackRate = rate;
      saveState();
    });

    $("btnSetA").addEventListener("click", () => {
      loopPassageIdx = null;
      loopParaKey = null;
      singleParaStopSec = null;
      loopA = $("audioEl").currentTime || 0;
      if (loopB !== null && loopB <= loopA) loopB = null;
      renderABStatus();
      renderPracticeWorkspace();
    });
    $("btnSetB").addEventListener("click", () => {
      const cur = $("audioEl").currentTime || 0;
      if (loopA === null) {
        showToast("请先点击「设 A 点」");
        return;
      }
      if (cur <= loopA + 0.5) {
        showToast("B 点需要晚于 A 点");
        return;
      }
      loopPassageIdx = null;
      loopParaKey = null;
      singleParaStopSec = null;
      loopB = cur;
      seekToSeconds(loopA, true);
      renderABStatus();
      renderPracticeWorkspace();
    });
    $("btnClearAB").addEventListener("click", () => {
      clearABLoop(true);
      renderPracticeWorkspace();
    });
    $("btnLoopPassage").addEventListener("click", () => {
      const p = getActivePaper();
      if (!p) return;
      const idx = findPlayingPassageIndex(p, $("audioEl").currentTime || 0);
      togglePassageLoop(p, idx);
    });

    $("passageJumpPills").addEventListener("click", (e) => {
      const btn = e.target.closest(".jump-pill");
      if (!btn) return;
      const p = getActivePaper();
      const idx = Number(btn.dataset.psgIdx);
      const psg = p && p.passages[idx];
      if (!psg) return;
      singleParaStopSec = null;
      if (psg.startMs != null) seekToSeconds(psg.startMs / 1000, true);
      const card = document.querySelector(`.passage-card[data-psg-idx="${idx}"]`);
      if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    // Score banner & Answer sheet
    $("scoreBanner").addEventListener("click", (e) => {
      if (e.target.id === "btnBannerStudy") {
        state.mode = "study";
        saveState();
        renderPracticeWorkspace();
      } else if (e.target.id === "btnBannerRetry") {
        $("btnResetPaper").click();
      }
    });

    document.querySelectorAll(".sec-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        state.secFilter = pill.dataset.sec;
        saveState();
        renderPracticeWorkspace();
      });
    });

    $("toggleShowStems").addEventListener("change", (e) => {
      state.showStems = e.target.checked;
      saveState();
      renderPracticeWorkspace();
    });

    $("toggleOnlyWrong").addEventListener("change", (e) => {
      state.onlyWrong = e.target.checked;
      saveState();
      renderPracticeWorkspace();
    });

    $("answerSheetGrid").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-jump-q]");
      if (!btn) return;
      const qNum = Number(btn.dataset.jumpQ);
      if (state.secFilter !== "ALL") {
        state.secFilter = "ALL";
        saveState();
        renderPracticeWorkspace();
      }
      const el = document.getElementById(`question-${qNum}`);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    });

    // Passages & Questions delegation
    $("passagesContainer").addEventListener("click", (e) => {
      const paper = getActivePaper();
      if (!paper) return;

      const optBtn = e.target.closest(".opt-btn[data-q-num]");
      if (optBtn) {
        if (isPaperSubmitted(paper.id)) return;
        const qNum = Number(optBtn.dataset.qNum);
        const ltr = optBtn.dataset.opt;
        if (!state.answers[paper.id]) state.answers[paper.id] = {};
        state.answers[paper.id][qNum] = ltr;
        saveState();
        renderSidebarList();
        renderPracticeWorkspace();
        return;
      }

      const playPsg = e.target.closest(".btn-play-psg");
      if (playPsg) {
        const idx = Number(playPsg.dataset.psgIdx);
        const psg = paper.passages[idx];
        if (psg && psg.startMs != null) {
          singleParaStopSec = null;
          clearABLoop(true);
          seekToSeconds(psg.startMs / 1000, true);
          renderPracticeWorkspace();
        }
        return;
      }

      const loopPsg = e.target.closest(".btn-loop-psg");
      if (loopPsg) {
        const idx = Number(loopPsg.dataset.psgIdx);
        togglePassageLoop(paper, idx);
        return;
      }

      const toggleT = e.target.closest(".btn-toggle-transcript");
      if (toggleT) {
        const idx = Number(toggleT.dataset.psgIdx);
        const tKey = `${paper.id}__${idx}`;
        const cur = openTranscripts[tKey] !== undefined ? openTranscripts[tKey] : state.mode === "study";
        openTranscripts[tKey] = !cur;
        renderPracticeWorkspace();
        return;
      }

      const playParaBtn = e.target.closest(".btn-play-para");
      if (playParaBtn) {
        const psgIdx = Number(playParaBtn.dataset.psgIdx);
        const paraIdx = Number(playParaBtn.dataset.paraIdx);
        const psg = paper.passages[psgIdx];
        const pr = psg && psg.paragraphs[paraIdx];
        if (pr && pr.startMs != null && pr.endMs != null) {
          clearABLoop(true);
          singleParaStopSec = pr.endMs / 1000;
          seekToSeconds(pr.startMs / 1000, true);
          renderPracticeWorkspace();
        } else if (psg && psg.startMs != null) {
          singleParaStopSec = null;
          seekToSeconds(psg.startMs / 1000, true);
          showToast("该段正在生成精确时间戳，已跳至本篇开头");
        }
        return;
      }

      const loopParaBtn = e.target.closest(".btn-loop-para");
      if (loopParaBtn) {
        const psgIdx = Number(loopParaBtn.dataset.psgIdx);
        const paraIdx = Number(loopParaBtn.dataset.paraIdx);
        toggleParaLoop(paper, psgIdx, paraIdx);
        return;
      }

      const seekQ = e.target.closest(".btn-seek-q");
      if (seekQ) {
        singleParaStopSec = null;
        clearABLoop(true);
        seekToSeconds(Number(seekQ.dataset.seekMs) / 1000, true);
        return;
      }

      const starQ = e.target.closest(".btn-star-q");
      if (starQ) {
        const key = qKey(paper.id, starQ.dataset.qNum);
        if (state.starredQuestions[key]) delete state.starredQuestions[key];
        else state.starredQuestions[key] = true;
        saveState();
        updateGlobalCounts();
        renderPracticeWorkspace();
        return;
      }

      const misQ = e.target.closest(".btn-mistake-q");
      if (misQ) {
        const qNum = Number(misQ.dataset.qNum);
        const key = qKey(paper.id, qNum);
        const q = paper.questions.find((x) => x.num === qNum);
        const currentlyMistake = q && isQuestionMistake(paper, q);
        if (currentlyMistake) {
          delete state.manualMistakes[key];
          state.resolvedMistakes[key] = true;
        } else {
          state.manualMistakes[key] = true;
          delete state.resolvedMistakes[key];
        }
        saveState();
        updateGlobalCounts();
        renderPracticeWorkspace();
        return;
      }

      const locBtn = e.target.closest(".locate-pill");
      if (locBtn) {
        const psgIdx = Number(locBtn.dataset.locatePsg);
        const pRef = locBtn.dataset.locatePref;
        const tKey = `${paper.id}__${psgIdx}`;
        openTranscripts[tKey] = true;
        highlightedParaId = `${psgIdx}__${pRef}`;
        renderPracticeWorkspace();
        const target = document.getElementById(`para-${paper.id}-${psgIdx}-${pRef}`);
        if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
    });

    $("passagesContainer").addEventListener("change", (e) => {
      if (e.target.classList.contains("chk-zh-visible")) {
        state.transcriptZhVisible = e.target.checked;
        saveState();
        renderPracticeWorkspace();
      }
    });

    // Mistakes View
    $("mistakeSourceFilter").addEventListener("change", renderMistakesView);
    $("mistakeSectionFilter").addEventListener("change", renderMistakesView);
    $("mistakeQTypeFilter").addEventListener("change", renderMistakesView);

    $("mistakesList").addEventListener("click", (e) => {
      const jumpBtn = e.target.closest(".btn-jump-paper-q");
      if (jumpBtn) {
        const pid = jumpBtn.dataset.paperId;
        const qNum = Number(jumpBtn.dataset.qNum);
        state.mode = "study";
        state.secFilter = "ALL";
        switchView("practice");
        selectPaper(pid, false);
        setTimeout(() => {
          const el = document.getElementById(`question-${qNum}`);
          if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 60);
        return;
      }

      const resBtn = e.target.closest(".btn-resolve-mistake");
      if (resBtn) {
        const key = qKey(resBtn.dataset.paperId, resBtn.dataset.qNum);
        delete state.manualMistakes[key];
        state.resolvedMistakes[key] = true;
        saveState();
        updateGlobalCounts();
        renderMistakesView();
        showToast("已移出错题本");
      }
    });

    // Skills View
    document.querySelectorAll("[data-skills-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeSkillsTab = btn.dataset.skillsTab;
        renderSkillsView();
      });
    });
    $("synSearchInput").addEventListener("input", renderSynonymsList);
    $("synSectionFilter").addEventListener("change", renderSynonymsList);
    $("synonymGrid").addEventListener("click", (e) => {
      const sp = e.target.closest(".btn-speak-syn");
      if (sp) speakText(sp.dataset.speak);
    });

    $("fcSectionFilter").addEventListener("change", () => rebuildFlashcardDeck(false));
    $("btnFcShuffle").addEventListener("click", () => rebuildFlashcardDeck(true));
    $("flashcardBox").addEventListener("click", () => {
      fcFlipped = !fcFlipped;
      renderFlashcard();
    });
    $("btnFcPrev").addEventListener("click", () => {
      if (!fcDeck.length) return;
      fcIndex = (fcIndex - 1 + fcDeck.length) % fcDeck.length;
      fcFlipped = false;
      renderFlashcard();
    });
    $("btnFcNext").addEventListener("click", () => {
      if (!fcDeck.length) return;
      fcIndex = (fcIndex + 1) % fcDeck.length;
      fcFlipped = false;
      renderFlashcard();
    });
    $("btnFcSpeak").addEventListener("click", () => {
      const c = fcDeck[fcIndex];
      if (c) speakText(fcFlipped ? `${c.heard}. ${c.option}` : c.heard);
    });

    // Stats View
    $("statsTableWrap").addEventListener("click", (e) => {
      const btn = e.target.closest(".btn-open-paper");
      if (!btn) return;
      switchView("practice");
      selectPaper(btn.dataset.paperId, false);
    });

    // Keyboard shortcuts for listening
    document.addEventListener("keydown", (e) => {
      if (state.activeView !== "practice") return;
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.code === "Space") {
        e.preventDefault();
        $("btnPlayPause").click();
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        $("btnRewind5").click();
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        $("btnForward5").click();
      }
    });
  }

  function togglePassageLoop(paper, psgIdx) {
    if (loopPassageIdx === psgIdx) {
      clearABLoop(true);
      renderPracticeWorkspace();
      return;
    }
    const psg = paper.passages[psgIdx];
    if (!psg || psg.startMs == null || psg.endMs == null) {
      showToast("当前篇章缺少时间戳");
      return;
    }
    singleParaStopSec = null;
    loopParaKey = null;
    loopPassageIdx = psgIdx;
    loopA = psg.startMs / 1000;
    loopB = psg.endMs / 1000;
    seekToSeconds(loopA, true);
    renderABStatus();
    renderPracticeWorkspace();
  }

  function toggleParaLoop(paper, psgIdx, paraIdx) {
    const key = `${paper.id}__${psgIdx}__${paraIdx}`;
    if (loopParaKey === key) {
      clearABLoop(true);
      renderPracticeWorkspace();
      return;
    }
    const psg = paper.passages[psgIdx];
    const pr = psg && psg.paragraphs[paraIdx];
    if (!pr || pr.startMs == null || pr.endMs == null) {
      showToast("该段缺少精确时间戳");
      return;
    }
    singleParaStopSec = null;
    loopPassageIdx = null;
    loopParaKey = key;
    loopA = pr.startMs / 1000;
    loopB = pr.endMs / 1000;
    seekToSeconds(loopA, true);
    renderABStatus();
    renderPracticeWorkspace();
  }

  /* ---------------- Init ---------------- */
  function init() {
    applyTheme();
    populateSidebarFilters();
    populateMistakeFilters();
    setupAudioEvents();
    bindEvents();
    updateGlobalCounts();
    applySidebarFilters();

    const active = getActivePaper();
    if (active) {
      loadAudioForPaper(active, false);
      renderPracticeWorkspace();
    }
    switchView(state.activeView || "practice");
  }

  init();
})();
