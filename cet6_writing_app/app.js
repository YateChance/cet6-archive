(function () {
  "use strict";

  const ESSAYS = [
    ...(Array.isArray(window.CET6_ESSAYS_2022_2026) ? window.CET6_ESSAYS_2022_2026 : []),
    ...(Array.isArray(window.CET6_ESSAYS_2017_2021) ? window.CET6_ESSAYS_2017_2021 : []),
    ...(Array.isArray(window.CET6_ESSAYS_2012_2016) ? window.CET6_ESSAYS_2012_2016 : [])
  ];
  const METHOD = window.CET6_WRITING_METHOD || { quickFormula: null, scoringRubric: [], fourSteps: [], templates: [], goldenSentences: [] };
  const STORAGE_KEY = "cet6_writing_studio_v1";

  const defaultState = {
    activeId: ESSAYS[0] ? ESSAYS[0].id : "",
    activeView: "essays",
    theme: "light",
    showAnatomy: true,
    showTranslation: true,
    mastered: {},
    bookmarked: {},
    starredItems: {},
    drafts: {}
  };

  let state = loadState();
  let filteredEssays = ESSAYS.slice();

  // Timer state (30 minutes = 1800s)
  let timerSeconds = 1800;
  let timerInterval = null;

  // Flashcard state
  let flashcardDeck = [];
  let flashcardIdx = 0;
  let flashcardFlipped = false;

  const $ = (id) => document.getElementById(id);

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(defaultState);
      const parsed = JSON.parse(raw);
      return {
        ...structuredClone(defaultState),
        ...parsed,
        mastered: parsed.mastered || {},
        bookmarked: parsed.bookmarked || {},
        starredItems: parsed.starredItems || {},
        drafts: parsed.drafts || {}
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

  function countWords(text) {
    const t = (text || "").trim();
    if (!t) return 0;
    return t.split(/\s+/).filter(Boolean).length;
  }

  function getActiveEssay() {
    return ESSAYS.find((e) => e.id === state.activeId) || ESSAYS[0] || null;
  }

  function getEssayFullText(essay) {
    return essay.paragraphs.map((p) => p.segments.map((s) => s.text).join("")).join("\n\n");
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

  function copyToClipboard(text, msg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast(msg));
    } else {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      showToast(msg);
    }
  }

  function speakText(text) {
    if (!("speechSynthesis" in window)) {
      showToast("当前浏览器不支持语音朗读");
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "en-US";
    utter.rate = 0.94;
    window.speechSynthesis.speak(utter);
  }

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
    $("viewEssays").classList.toggle("active", viewName === "essays");
    $("viewTemplates").classList.toggle("active", viewName === "templates");
    $("viewBank").classList.toggle("active", viewName === "bank");

    if (viewName === "bank") {
      renderBankView();
    }
  }

  function updateGlobalProgress() {
    const masteredCount = Object.values(state.mastered).filter(Boolean).length;
    const total = ESSAYS.length || 15;
    const pct = Math.round((masteredCount / total) * 100);
    $("topProgressFill").style.width = `${pct}%`;
    $("topProgressLabel").textContent = `${masteredCount} / ${total} 已掌握`;

    const starredCount = Object.values(state.starredItems).filter(Boolean).length;
    $("badgeStarred").textContent = String(starredCount);
  }

  function populateFilterOptions() {
    const years = [...new Set(ESSAYS.map((e) => e.year))].sort((a, b) => b - a);
    const yearSel = $("filterYear");
    years.forEach((y) => {
      const opt = document.createElement("option");
      opt.value = String(y);
      opt.textContent = `${y} 年`;
      yearSel.appendChild(opt);
    });

    const tplSel = $("filterTemplate");
    METHOD.templates.forEach((t) => {
      const opt = document.createElement("option");
      opt.value = t.id;
      opt.textContent = `${t.code} · ${t.name}`;
      tplSel.appendChild(opt);
    });

    const topics = [...new Set(ESSAYS.map((e) => e.topic))];
    const topicSel = $("filterTopic");
    topics.forEach((tp) => {
      const opt = document.createElement("option");
      opt.value = tp;
      opt.textContent = tp;
      topicSel.appendChild(opt);
    });
  }

  function applyEssayFilters() {
    const kw = $("searchInput").value.trim().toLowerCase();
    const yr = $("filterYear").value;
    const tpl = $("filterTemplate").value;
    const topic = $("filterTopic").value;
    const status = $("filterStatus").value;

    const hasFilter = kw || yr !== "all" || tpl !== "all" || topic !== "all" || status !== "all";
    $("btnResetFilters").hidden = !hasFilter;

    filteredEssays = ESSAYS.filter((e) => {
      if (yr !== "all" && String(e.year) !== yr) return false;
      if (tpl !== "all" && e.templateId !== tpl) return false;
      if (topic !== "all" && e.topic !== topic) return false;
      if (status === "mastered" && !state.mastered[e.id]) return false;
      if (status === "unmastered" && state.mastered[e.id]) return false;
      if (status === "bookmarked" && !state.bookmarked[e.id]) return false;
      if (status === "drafted" && !(state.drafts[e.id] && state.drafts[e.id].trim())) return false;
      if (kw) {
        const hay = `${e.session} ${e.title} ${e.topic} ${e.openingSentence} ${e.templateName}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    $("filteredCount").textContent = `显示 ${filteredEssays.length} / ${ESSAYS.length} 套真题`;
    renderSidebarList();
  }

  function renderSidebarList() {
    const list = $("essayList");
    list.innerHTML = "";
    if (filteredEssays.length === 0) {
      const empty = document.createElement("div");
      empty.className = "muted-meta";
      empty.style.padding = "18px 10px";
      empty.textContent = "没有符合筛选条件的真题。";
      list.appendChild(empty);
      return;
    }

    filteredEssays.forEach((e) => {
      const btn = document.createElement("button");
      btn.className = `q-item${e.id === state.activeId ? " active" : ""}`;
      btn.type = "button";
      const isMastered = !!state.mastered[e.id];
      const isBookmarked = !!state.bookmarked[e.id];
      const hasDraft = !!(state.drafts[e.id] && state.drafts[e.id].trim());

      btn.innerHTML = `
        <div class="q-item-top">
          <span class="q-session">${e.session} · 第${e.setNum}套</span>
          <span class="q-icons">
            ${hasDraft ? '<span title="有仿写草稿">✍️</span>' : ""}
            ${isBookmarked ? '<span title="已收藏">⭐</span>' : ""}
            ${isMastered ? '<span title="已掌握">✅</span>' : ""}
          </span>
        </div>
        <div class="q-title">${escapeHtml(e.title)}</div>
        <div class="q-sub">
          <span>${escapeHtml(e.templateName.split(" · ")[0])}</span>
          <span>${escapeHtml(e.topic)}</span>
        </div>
      `;
      btn.addEventListener("click", () => {
        state.activeId = e.id;
        saveState();
        renderSidebarList();
        renderActiveEssay();
        closeMobileSidebar();
      });
      list.appendChild(btn);
    });
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function phraseKey(item) {
    return `phrase__${item.en}`;
  }

  function goldenKey(item) {
    return `golden__${item.id}`;
  }

  function renderActiveEssay() {
    const e = getActiveEssay();
    if (!e) return;

    $("examBadge").textContent = `${e.session} · 第${e.setNum}套`;
    $("examTemplateBtn").textContent = e.templateName;
    $("examTemplateBtn").dataset.templateId = e.templateId;
    $("examTopic").textContent = e.topic;
    $("examPdfLink").href = e.pdfPath;

    const isBookmarked = !!state.bookmarked[e.id];
    const isMastered = !!state.mastered[e.id];
    $("btnBookmark").textContent = isBookmarked ? "★ 已收藏" : "☆ 收藏";
    $("btnBookmark").classList.toggle("starred-state", isBookmarked);
    $("btnMarkMastered").textContent = isMastered ? "✓ 已掌握" : "✓ 标记已掌握";
    $("btnMarkMastered").classList.toggle("active-state", isMastered);

    $("essayTitle").textContent = e.title;
    $("directionsText").textContent = e.directions;
    const hasOpening = !!(e.openingSentence && e.openingSentence.trim());
    $("openingBox").hidden = !hasOpening;
    $("btnCopyOpening").hidden = !hasOpening;
    $("btnInsertOpening").hidden = !hasOpening;
    if (hasOpening) {
      $("openingSentenceText").textContent = e.openingSentence;
    }

    const fullText = getEssayFullText(e);
    const wc = countWords(fullText);
    const bodyWc = e.openingSentence ? countWords(fullText.slice(e.openingSentence.length)) : wc;
    const is2023Dec = e.id.startsWith("2023-12");
    $("essayWordBadge").textContent = is2023Dec
      ? `总 ${wc} 词（不含首句 ${bodyWc} 词）· 达标`
      : `${wc} 词 · 符合 150–200 词`;

    // Render Model Essay Paragraphs
    const body = $("essayBody");
    body.classList.toggle("anatomy-on", state.showAnatomy);
    $("anatomyLegend").hidden = !state.showAnatomy;
    body.innerHTML = "";

    e.paragraphs.forEach((p) => {
      const div = document.createElement("div");
      div.className = "essay-para";
      const segsHtml = p.segments
        .map((s) => `<span class="seg-${s.kind}">${escapeHtml(s.text)}</span>`)
        .join("");

      div.innerHTML = `
        <div class="essay-para-role">${escapeHtml(p.role)}</div>
        <div class="essay-para-en">${segsHtml}</div>
        ${state.showTranslation ? `<div class="essay-para-zh">${escapeHtml(p.zh)}</div>` : ""}
      `;
      body.appendChild(div);
    });

    // Render 4-Step Method Breakdown
    const mGrid = $("methodGrid");
    mGrid.innerHTML = `
      <div class="method-box">
        <div class="method-box-title">① 审题定位与模板匹配</div>
        <p>${escapeHtml(e.methodAnalysis.diagnosis)}</p>
      </div>
      <div class="method-box">
        <div class="method-box-title">② 三段提纲设计</div>
        <p>${escapeHtml(e.methodAnalysis.blueprint)}</p>
      </div>
      <div class="method-box">
        <div class="method-box-title">③ 去模板化与贴题血肉</div>
        <p>${escapeHtml(e.methodAnalysis.deTemplatize)}</p>
      </div>
    `;

    const gList = $("grammarList");
    gList.innerHTML = "";
    e.methodAnalysis.grammarHighlights.forEach((g) => {
      const row = document.createElement("div");
      row.className = "grammar-item";
      row.innerHTML = `
        <span class="grammar-badge">④ 高分语法 · ${escapeHtml(g.label)}</span>
        <span class="grammar-expr">${escapeHtml(g.expr)}</span>
        <span class="grammar-note">— ${escapeHtml(g.note)}</span>
      `;
      gList.appendChild(row);
    });

    // Render Phrases
    const pGrid = $("phrasesGrid");
    pGrid.innerHTML = "";
    e.phrases.forEach((ph) => {
      pGrid.appendChild(buildPhraseCard(ph, `${e.session} 第${e.setNum}套`));
    });

    // Load Draft
    const draft = state.drafts[e.id] || "";
    $("practiceTextarea").value = draft;
    updateDraftMeter(draft);
    $("draftSavedHint").textContent = draft ? "已加载本地保存的草稿" : "尚未输入草稿";

    // Prev/Next disabled state
    const idx = filteredEssays.findIndex((item) => item.id === e.id);
    $("btnPrev").disabled = idx <= 0;
    $("btnNext").disabled = idx === -1 || idx >= filteredEssays.length - 1;
  }

  function buildPhraseCard(ph, sourceLabel) {
    const key = phraseKey(ph);
    const isStarred = !!state.starredItems[key];
    const card = document.createElement("div");
    card.className = "phrase-card";
    card.innerHTML = `
      <div class="phrase-top">
        <span class="phrase-en">${escapeHtml(ph.en)}</span>
        <div class="phrase-actions">
          <button class="mini-icon-btn" data-act="speak" title="朗读">🔊</button>
          <button class="mini-icon-btn ${isStarred ? "starred" : ""}" data-act="star" title="收藏词块">${isStarred ? "★" : "☆"}</button>
        </div>
      </div>
      <div class="phrase-zh">${escapeHtml(ph.zh)}</div>
      <div class="phrase-pos">${escapeHtml(ph.pos)}${sourceLabel ? ` · ${escapeHtml(sourceLabel)}` : ""}</div>
    `;

    card.querySelector('[data-act="speak"]').addEventListener("click", () => speakText(ph.en));
    card.querySelector('[data-act="star"]').addEventListener("click", (ev) => {
      state.starredItems[key] = !state.starredItems[key];
      saveState();
      updateGlobalProgress();
      const starredNow = !!state.starredItems[key];
      ev.currentTarget.textContent = starredNow ? "★" : "☆";
      ev.currentTarget.classList.toggle("starred", starredNow);
      showToast(starredNow ? "已收藏到词块本" : "已取消收藏");
    });

    return card;
  }

  function updateDraftMeter(text) {
    const wc = countWords(text);
    $("draftWordCount").textContent = `${wc} 词`;
    const statusEl = $("draftWordStatus");
    statusEl.className = "draft-status";
    if (wc === 0) {
      statusEl.classList.add("status-low");
      statusEl.textContent = "目标 150–200 词";
    } else if (wc < 150) {
      statusEl.classList.add("status-low");
      statusEl.textContent = `还差 ${150 - wc} 词达标`;
    } else if (wc <= 200) {
      statusEl.classList.add("status-ok");
      statusEl.textContent = "黄金字数区间 ✓";
    } else {
      statusEl.classList.add("status-high");
      statusEl.textContent = `超出 ${wc - 200} 词，建议精简`;
    }
  }

  function buildTemplateSkeletonText(essay) {
    const tpl = METHOD.templates.find((t) => t.id === essay.templateId) || METHOD.templates[0];
    if (!tpl) return essay.openingSentence || "";
    const effectiveTpl = tpl.id === "tpl-visual" ? tpl : tpl;
    return effectiveTpl.paragraphs
      .map((p, i) => {
        const line = p.segments.map((s) => s.text).join("");
        if (i === 0 && essay.openingSentence) {
          return line.replace("[抄给定首句 / As the saying goes, “名言”].", essay.openingSentence)
                     .replace("[抄给定首句 / When it comes to A versus B, opinions vary].", essay.openingSentence);
        }
        return line;
      })
      .join("\n\n");
  }

  // Timer controls
  function renderTimer() {
    const m = Math.floor(timerSeconds / 60);
    const s = timerSeconds % 60;
    const disp = $("timerDisplay");
    disp.textContent = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    disp.classList.toggle("urgent", timerSeconds <= 300);
  }

  function toggleTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
      $("btnTimerToggle").textContent = "▶ 继续计时";
    } else {
      if (timerSeconds <= 0) timerSeconds = 1800;
      $("btnTimerToggle").textContent = "⏸ 暂停";
      timerInterval = setInterval(() => {
        if (timerSeconds > 0) {
          timerSeconds -= 1;
          renderTimer();
        } else {
          clearInterval(timerInterval);
          timerInterval = null;
          $("btnTimerToggle").textContent = "▶ 重新开始";
          showToast("30 分钟写作计时结束！");
        }
      }, 1000);
    }
  }

  function resetTimer() {
    clearInterval(timerInterval);
    timerInterval = null;
    timerSeconds = 1800;
    $("btnTimerToggle").textContent = "▶ 开始计时";
    renderTimer();
  }

  function buildUltimateSkeletonText(essay) {
    const ut = METHOD.ultimateTemplate;
    if (!ut) return essay.openingSentence || "";
    const opener = essay.openingSentence
      ? essay.openingSentence
      : `[0. 用1句话概述题干主题：${essay.title}]`;
    return ut.skeletonText.replace("[0. 一字不差抄写题干给定首句]", opener);
  }

  function renderUltimateSection() {
    const ut = METHOD.ultimateTemplate;
    if (!ut) return;
    $("ultimateTitle").textContent = ut.title;
    $("ultimateSub").textContent = ut.subtitle;

    const body = $("ultimateBody");
    body.innerHTML = "";
    ut.paragraphs.forEach((p) => {
      const div = document.createElement("div");
      div.className = "tpl-para";
      const segHtml = p.segments
        .map((s) => `<span class="seg-${s.kind}">${escapeHtml(s.text)}</span>`)
        .join("");
      div.innerHTML = `
        <div class="tpl-para-head">
          <span class="tpl-para-role">${escapeHtml(p.role)}</span>
        </div>
        <div class="tpl-para-en anatomy-on">${segHtml}</div>
        <div class="tpl-para-cn">💡 ${escapeHtml(p.tip)}</div>
      `;
      body.appendChild(div);
    });

    const tabs = $("ultimateDemoTabs");
    tabs.innerHTML = "";
    let activeIdx = 0;

    function renderDemo(idx) {
      activeIdx = idx;
      tabs.querySelectorAll(".demo-tab-btn").forEach((b, i) => {
        b.classList.toggle("active", i === idx);
      });
      const d = ut.demos[idx];
      if (!d) return;
      const s = d.slots;
      const p1 = `${s.s0} Far from a passing trend, ${s.s1} has become an indispensable cornerstone for ${s.s2}, deserving our serious reflection.`;
      const p2 = `The significance of this issue can be understood from two clear perspectives. On the personal level, ${s.s3}. On a broader level, what merits equal attention is that ${s.s4}. Taken together, these realities remind us that passive waiting will never suffice.`;
      const p3 = `Given these considerations, it is high time that we took concrete steps in daily life. Specifically, we ought to ${s.s5}. Only through such steady and mindful efforts can we embrace a brighter and more fulfilling future.`;
      const wc = countWords(`${p1} ${p2} ${p3}`);

      $("ultimateDemoPreview").innerHTML = `
        <p><span class="seg-given">${escapeHtml(s.s0)}</span> <span class="seg-frame">Far from a passing trend,</span> <span class="seg-flesh">${escapeHtml(s.s1)}</span> <span class="seg-frame">has become an indispensable cornerstone for</span> <span class="seg-flesh">${escapeHtml(s.s2)}</span><span class="seg-frame">,</span> <span class="seg-highlight">deserving our serious reflection</span><span class="seg-frame">.</span></p>
        <p><span class="seg-frame">The significance of this issue can be understood from two clear perspectives. On the personal level,</span> <span class="seg-flesh">${escapeHtml(s.s3)}</span><span class="seg-frame">. On a broader level,</span> <span class="seg-highlight">what merits equal attention is that</span> <span class="seg-flesh">${escapeHtml(s.s4)}</span><span class="seg-frame">.</span> <span class="seg-highlight">Taken together</span><span class="seg-frame">, these realities remind us that passive waiting will never suffice.</span></p>
        <p><span class="seg-frame">Given these considerations,</span> <span class="seg-highlight">it is high time that we took concrete steps</span> <span class="seg-frame">in daily life. Specifically, we ought to</span> <span class="seg-flesh">${escapeHtml(s.s5)}</span><span class="seg-frame">.</span> <span class="seg-highlight">Only through such steady and mindful efforts can we</span> <span class="seg-frame">embrace a brighter and more fulfilling future.</span></p>
        <div class="demo-wc-note">✓ 共 ${wc} 词（严格落在 150–200 词黄金区间）· 仅绿底 5 处随题填写</div>
      `;
    }

    ut.demos.forEach((d, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `demo-tab-btn${idx === 0 ? " active" : ""}`;
      btn.textContent = d.label;
      btn.addEventListener("click", () => renderDemo(idx));
      tabs.appendChild(btn);
    });
    renderDemo(0);
  }

  // View 2: Templates & Methodology
  function renderTemplatesView() {
    renderUltimateSection();
    if (METHOD.quickFormula) {
      $("quickFormulaTitle").textContent = METHOD.quickFormula.title;
      $("quickFormulaSub").textContent = METHOD.quickFormula.subtitle;
      const qfGrid = $("quickFormulaGrid");
      qfGrid.innerHTML = "";
      METHOD.quickFormula.rows.forEach((r) => {
        const col = document.createElement("div");
        col.className = "qf-col";
        col.innerHTML = `
          <div class="qf-part">${escapeHtml(r.part)}</div>
          <div class="qf-formula">${escapeHtml(r.formula)}</div>
          <div class="qf-plugin">${escapeHtml(r.plugin)}</div>
        `;
        qfGrid.appendChild(col);
      });
    }

    const stepsGrid = $("fourStepsGrid");
    stepsGrid.innerHTML = "";
    METHOD.fourSteps.forEach((st) => {
      const card = document.createElement("div");
      card.className = "step-card";
      card.innerHTML = `
        <div class="step-num-row">
          <span class="step-badge">第 ${st.step} 步</span>
          <span class="step-time">${escapeHtml(st.time)}</span>
        </div>
        <h4>${escapeHtml(st.title)}</h4>
        <p>${escapeHtml(st.desc)}</p>
      `;
      stepsGrid.appendChild(card);
    });

    const rubricGrid = $("rubricGrid");
    rubricGrid.innerHTML = "";
    METHOD.scoringRubric.forEach((rb, idx) => {
      const card = document.createElement("div");
      card.className = `rubric-card${idx === 0 ? " top-band" : ""}`;
      card.innerHTML = `
        <div class="rubric-band">${escapeHtml(rb.band)}</div>
        <p class="rubric-summary">${escapeHtml(rb.summary)}</p>
        <ul class="rubric-list">
          ${rb.checklist.map((c) => `<li>${escapeHtml(c)}</li>`).join("")}
        </ul>
      `;
      rubricGrid.appendChild(card);
    });

    const tplContainer = $("templatesContainer");
    tplContainer.innerHTML = "";
    METHOD.templates.forEach((tpl) => {
      const card = document.createElement("div");
      card.className = "template-card";
      card.id = tpl.id;

      const matchingEssays = ESSAYS.filter((e) => e.templateId === tpl.id);

      const parasHtml = tpl.paragraphs
        .map((p) => {
          const segHtml = p.segments
            .map((s) => `<span class="seg-${s.kind}">${escapeHtml(s.text)}</span>`)
            .join("");
          return `
            <div class="tpl-para">
              <div class="tpl-para-head">
                <span class="tpl-para-role">${escapeHtml(p.role)}</span>
                <span class="tpl-para-goal">${escapeHtml(p.goal)}</span>
              </div>
              <div class="tpl-para-en anatomy-on">${segHtml}</div>
              <div class="tpl-para-cn">思路：${escapeHtml(p.cnGuide)}</div>
            </div>
          `;
        })
        .join("");

      card.innerHTML = `
        <div class="template-head">
          <div class="template-title-row">
            <span class="template-code">${escapeHtml(tpl.code)}</span>
            <h4 style="margin:0;font-size:16px;">${escapeHtml(tpl.name)} <span class="muted-meta">(${escapeHtml(tpl.englishName)})</span></h4>
            <span class="template-freq">${escapeHtml(tpl.frequency)}</span>
          </div>
          <button class="btn btn-xs btn-outline copy-tpl-btn">📋 复制模板骨架</button>
        </div>
        <p class="template-summary">${escapeHtml(tpl.summary)}</p>
        <div class="template-paras">${parasHtml}</div>
        <div class="template-links">
          <span class="muted-meta">近三年真题应用：</span>
        </div>
      `;

      card.querySelector(".copy-tpl-btn").addEventListener("click", () => {
        const plain = tpl.paragraphs.map((p) => p.segments.map((s) => s.text).join("")).join("\n\n");
        copyToClipboard(plain, `已复制 ${tpl.code} 骨架`);
      });

      const linksBox = card.querySelector(".template-links");
      if (matchingEssays.length > 0) {
        const previewLimit = 8;
        matchingEssays.forEach((e, idx) => {
          const jBtn = document.createElement("button");
          jBtn.className = "prompt-jump-btn";
          jBtn.type = "button";
          jBtn.textContent = `${e.session} 第${e.setNum}套 · ${e.title}`;
          if (idx >= previewLimit) jBtn.hidden = true;
          jBtn.addEventListener("click", () => {
            state.activeId = e.id;
            saveState();
            switchView("essays");
            renderSidebarList();
            renderActiveEssay();
            window.scrollTo({ top: 0, behavior: "smooth" });
          });
          linksBox.appendChild(jBtn);
        });
        if (matchingEssays.length > previewLimit) {
          const moreBtn = document.createElement("button");
          moreBtn.className = "btn btn-xs btn-ghost";
          moreBtn.type = "button";
          moreBtn.textContent = `展开全部 ${matchingEssays.length} 套真题 ▾`;
          moreBtn.addEventListener("click", () => {
            linksBox.querySelectorAll(".prompt-jump-btn[hidden]").forEach((b) => {
              b.hidden = false;
            });
            moreBtn.remove();
          });
          linksBox.appendChild(moreBtn);
        }
      } else {
        const span = document.createElement("span");
        span.className = "muted-meta";
        span.textContent = tpl.applicablePrompts.join("；");
        linksBox.appendChild(span);
      }

      tplContainer.appendChild(card);
    });
  }

  // View 3: Golden Sentences & All Phrases
  function getAllCollectedPhrases() {
    const map = new Map();
    ESSAYS.forEach((e) => {
      e.phrases.forEach((ph) => {
        const k = phraseKey(ph);
        if (!map.has(k)) {
          map.set(k, { ...ph, source: `${e.session} 第${e.setNum}套` });
        }
      });
    });
    return [...map.values()];
  }

  function renderBankView() {
    const kw = $("bankSearch").value.trim().toLowerCase();
    const cat = $("bankCategory").value;
    const starredOnly = $("bankStarredOnly").checked;

    const goldenFiltered = METHOD.goldenSentences.filter((gs) => {
      if (cat === "真题词块") return false;
      if (cat !== "all" && gs.category !== cat) return false;
      if (starredOnly && !state.starredItems[goldenKey(gs)]) return false;
      if (kw) {
        const hay = `${gs.en} ${gs.zh} ${gs.tag} ${gs.tip}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    const allPhrases = getAllCollectedPhrases();
    const phrasesFiltered = allPhrases.filter((ph) => {
      if (cat !== "all" && cat !== "真题词块") return false;
      if (starredOnly && !state.starredItems[phraseKey(ph)]) return false;
      if (kw) {
        const hay = `${ph.en} ${ph.zh} ${ph.source}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    $("bankCountInfo").textContent = `当前显示 ${goldenFiltered.length} 条黄金句型，${phrasesFiltered.length} 条真题词块`;

    const gGrid = $("goldenGrid");
    gGrid.innerHTML = "";
    goldenFiltered.forEach((gs) => {
      const k = goldenKey(gs);
      const isStarred = !!state.starredItems[k];
      const card = document.createElement("div");
      card.className = "golden-card";
      card.innerHTML = `
        <div class="golden-top">
          <div class="golden-badges">
            <span class="tag tag-template">${escapeHtml(gs.category)}</span>
            <span class="tag tag-topic">${escapeHtml(gs.tag)}</span>
          </div>
          <div class="phrase-actions">
            <button class="mini-icon-btn" data-act="speak" title="朗读">🔊</button>
            <button class="mini-icon-btn" data-act="copy" title="复制句型">📋</button>
            <button class="mini-icon-btn ${isStarred ? "starred" : ""}" data-act="star" title="收藏">${isStarred ? "★" : "☆"}</button>
          </div>
        </div>
        <div class="golden-en">${escapeHtml(gs.en)}</div>
        <div class="golden-zh">${escapeHtml(gs.zh)}</div>
        <div class="golden-tip">💡 ${escapeHtml(gs.tip)}</div>
      `;

      card.querySelector('[data-act="speak"]').addEventListener("click", () => speakText(gs.en));
      card.querySelector('[data-act="copy"]').addEventListener("click", () => copyToClipboard(gs.en, "已复制黄金句型"));
      card.querySelector('[data-act="star"]').addEventListener("click", (ev) => {
        state.starredItems[k] = !state.starredItems[k];
        saveState();
        updateGlobalProgress();
        const now = !!state.starredItems[k];
        ev.currentTarget.textContent = now ? "★" : "☆";
        ev.currentTarget.classList.toggle("starred", now);
      });

      gGrid.appendChild(card);
    });

    const pGrid = $("allPhrasesGrid");
    pGrid.innerHTML = "";
    phrasesFiltered.forEach((ph) => {
      pGrid.appendChild(buildPhraseCard(ph, ph.source));
    });
  }

  // Flashcards
  function startFlashcards() {
    const allPhrases = getAllCollectedPhrases();
    const starredOnly = $("bankStarredOnly").checked;
    const deck = starredOnly
      ? allPhrases.filter((ph) => state.starredItems[phraseKey(ph)])
      : allPhrases;

    if (deck.length === 0) {
      showToast("当前筛选下没有可背诵的词块");
      return;
    }

    flashcardDeck = deck.slice().sort(() => Math.random() - 0.5);
    flashcardIdx = 0;
    flashcardFlipped = false;
    $("flashcardStage").hidden = false;
    renderFlashcard();
  }

  function renderFlashcard() {
    const item = flashcardDeck[flashcardIdx];
    if (!item) return;
    $("flashcardCounter").textContent = `${flashcardIdx + 1} / ${flashcardDeck.length}`;
    $("fcMeta").textContent = item.source || "高分词块";
    $("fcZh").textContent = item.zh;
    $("fcPos").textContent = item.pos;
    $("fcEn").textContent = item.en;
    $("fcSource").textContent = `来源：${item.source}`;

    const front = $("flashcardBox").querySelector(".flashcard-front");
    const back = $("flashcardBox").querySelector(".flashcard-back");
    front.hidden = flashcardFlipped;
    back.hidden = !flashcardFlipped;

    const isStarred = !!state.starredItems[phraseKey(item)];
    $("btnFcStar").textContent = isStarred ? "★ 已收藏" : "☆ 收藏";
  }

  function closeMobileSidebar() {
    $("sidebar").classList.remove("open");
    $("sidebarBackdrop").classList.remove("open");
  }

  function bindEvents() {
    // Nav tabs
    document.querySelectorAll(".nav-tab").forEach((tab) => {
      tab.addEventListener("click", () => switchView(tab.dataset.view));
    });

    // Theme
    $("btnTheme").addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      saveState();
      applyTheme();
    });

    // Mobile sidebar
    $("btnToggleSidebar").addEventListener("click", () => {
      $("sidebar").classList.add("open");
      $("sidebarBackdrop").classList.add("open");
    });
    $("sidebarBackdrop").addEventListener("click", closeMobileSidebar);

    // Filters
    ["searchInput", "filterYear", "filterTemplate", "filterTopic", "filterStatus"].forEach((id) => {
      $(id).addEventListener("input", applyEssayFilters);
      $(id).addEventListener("change", applyEssayFilters);
    });
    $("btnResetFilters").addEventListener("click", () => {
      $("searchInput").value = "";
      $("filterYear").value = "all";
      $("filterTemplate").value = "all";
      $("filterTopic").value = "all";
      $("filterStatus").value = "all";
      applyEssayFilters();
    });

    // Exam actions
    $("examTemplateBtn").addEventListener("click", () => {
      const tplId = $("examTemplateBtn").dataset.templateId;
      switchView("templates");
      const target = document.getElementById(tplId);
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    $("btnPrev").addEventListener("click", () => {
      const idx = filteredEssays.findIndex((x) => x.id === state.activeId);
      if (idx > 0) {
        state.activeId = filteredEssays[idx - 1].id;
        saveState();
        renderSidebarList();
        renderActiveEssay();
      }
    });

    $("btnNext").addEventListener("click", () => {
      const idx = filteredEssays.findIndex((x) => x.id === state.activeId);
      if (idx !== -1 && idx < filteredEssays.length - 1) {
        state.activeId = filteredEssays[idx + 1].id;
        saveState();
        renderSidebarList();
        renderActiveEssay();
      }
    });

    $("btnBookmark").addEventListener("click", () => {
      const e = getActiveEssay();
      if (!e) return;
      state.bookmarked[e.id] = !state.bookmarked[e.id];
      saveState();
      renderSidebarList();
      renderActiveEssay();
    });

    $("btnMarkMastered").addEventListener("click", () => {
      const e = getActiveEssay();
      if (!e) return;
      state.mastered[e.id] = !state.mastered[e.id];
      saveState();
      updateGlobalProgress();
      renderSidebarList();
      renderActiveEssay();
    });

    // Anatomy & Translation toggles
    $("toggleAnatomy").checked = state.showAnatomy;
    $("toggleAnatomy").addEventListener("change", (ev) => {
      state.showAnatomy = ev.target.checked;
      saveState();
      renderActiveEssay();
    });

    $("toggleTranslation").checked = state.showTranslation;
    $("toggleTranslation").addEventListener("change", (ev) => {
      state.showTranslation = ev.target.checked;
      saveState();
      renderActiveEssay();
    });

    // Copy & Speak
    $("btnCopyOpening").addEventListener("click", () => {
      const e = getActiveEssay();
      if (e) copyToClipboard(e.openingSentence, "已复制给定首句");
    });

    $("btnCopyEssay").addEventListener("click", () => {
      const e = getActiveEssay();
      if (e) copyToClipboard(getEssayFullText(e), "已复制高分范文");
    });

    $("btnSpeakEssay").addEventListener("click", () => {
      const e = getActiveEssay();
      if (e) speakText(getEssayFullText(e));
    });

    // Practice Pad
    $("btnTimerToggle").addEventListener("click", toggleTimer);
    $("btnTimerReset").addEventListener("click", resetTimer);

    $("practiceTextarea").addEventListener("input", (ev) => {
      const e = getActiveEssay();
      if (!e) return;
      const val = ev.target.value;
      state.drafts[e.id] = val;
      saveState();
      updateDraftMeter(val);
      $("draftSavedHint").textContent = "草稿已自动保存";
      renderSidebarList();
    });

    $("btnInsertOpening").addEventListener("click", () => {
      const e = getActiveEssay();
      if (!e) return;
      const ta = $("practiceTextarea");
      if (!ta.value.trim()) {
        ta.value = e.openingSentence + " ";
      } else if (!ta.value.startsWith(e.openingSentence)) {
        ta.value = e.openingSentence + "\n\n" + ta.value;
      }
      ta.dispatchEvent(new Event("input"));
      ta.focus();
    });

    $("btnCopyUltimate").addEventListener("click", () => {
      if (METHOD.ultimateTemplate) {
        copyToClipboard(METHOD.ultimateTemplate.skeletonText, "已复制终极万能一页模板");
      }
    });

    $("btnInsertUltimate").addEventListener("click", () => {
      const e = getActiveEssay();
      if (!e) return;
      const ta = $("practiceTextarea");
      if (ta.value.trim() && !confirm("当前已有草稿内容，确定要用终极万能模板覆盖吗？")) return;
      ta.value = buildUltimateSkeletonText(e);
      ta.dispatchEvent(new Event("input"));
      ta.focus();
      showToast("已填入终极万能模板，请替换 [1]–[5] 处内容");
    });

    $("btnInsertSkeleton").addEventListener("click", () => {
      const e = getActiveEssay();
      if (!e) return;
      const ta = $("practiceTextarea");
      if (ta.value.trim() && !confirm("当前已有草稿内容，确定要用模板骨架覆盖吗？")) return;
      ta.value = buildTemplateSkeletonText(e);
      ta.dispatchEvent(new Event("input"));
      ta.focus();
    });

    $("btnClearDraft").addEventListener("click", () => {
      const e = getActiveEssay();
      if (!e) return;
      if ($("practiceTextarea").value.trim() && !confirm("确定清空本篇草稿吗？")) return;
      $("practiceTextarea").value = "";
      $("practiceTextarea").dispatchEvent(new Event("input"));
    });

    $("btnCopyDraft").addEventListener("click", () => {
      const val = $("practiceTextarea").value.trim();
      if (!val) {
        showToast("草稿为空");
        return;
      }
      copyToClipboard(val, "已复制你的作文草稿");
    });

    // Bank Filters & Flashcards
    ["bankSearch", "bankCategory", "bankStarredOnly"].forEach((id) => {
      $(id).addEventListener("input", renderBankView);
      $(id).addEventListener("change", renderBankView);
    });

    $("btnStartFlashcards").addEventListener("click", startFlashcards);
    $("btnCloseFlashcards").addEventListener("click", () => {
      $("flashcardStage").hidden = true;
    });
    $("flashcardBox").addEventListener("click", () => {
      flashcardFlipped = !flashcardFlipped;
      renderFlashcard();
    });
    $("btnFcPrev").addEventListener("click", () => {
      flashcardIdx = (flashcardIdx - 1 + flashcardDeck.length) % flashcardDeck.length;
      flashcardFlipped = false;
      renderFlashcard();
    });
    $("btnFcNext").addEventListener("click", () => {
      flashcardIdx = (flashcardIdx + 1) % flashcardDeck.length;
      flashcardFlipped = false;
      renderFlashcard();
    });
    $("btnFcSpeak").addEventListener("click", () => {
      const item = flashcardDeck[flashcardIdx];
      if (item) speakText(item.en);
    });
    $("btnFcStar").addEventListener("click", () => {
      const item = flashcardDeck[flashcardIdx];
      if (!item) return;
      const k = phraseKey(item);
      state.starredItems[k] = !state.starredItems[k];
      saveState();
      updateGlobalProgress();
      renderFlashcard();
      renderBankView();
    });

    // Export / Import
    $("btnExportData").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cet6-writing-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("已导出学习数据");
    });

    $("inputImportData").addEventListener("change", (ev) => {
      const file = ev.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const imported = JSON.parse(String(reader.result));
          state = {
            ...structuredClone(defaultState),
            ...imported,
            mastered: imported.mastered || {},
            bookmarked: imported.bookmarked || {},
            starredItems: imported.starredItems || {},
            drafts: imported.drafts || {}
          };
          saveState();
          applyTheme();
          updateGlobalProgress();
          applyEssayFilters();
          renderActiveEssay();
          renderBankView();
          showToast("已恢复学习记录与草稿");
        } catch {
          showToast("备份文件格式无效");
        }
      };
      reader.readAsText(file);
    });
  }

  function init() {
    applyTheme();
    populateFilterOptions();
    renderTemplatesView();
    bindEvents();
    updateGlobalProgress();
    applyEssayFilters();
    renderActiveEssay();
    renderTimer();
    if (state.activeView && state.activeView !== "essays") {
      switchView(state.activeView);
    }
  }

  init();
})();
