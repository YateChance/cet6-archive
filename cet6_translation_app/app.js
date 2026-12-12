(function () {
  "use strict";

  const DATA = Array.isArray(window.CET6_TRANSLATIONS) ? window.CET6_TRANSLATIONS : [];
  const STORAGE_KEY = "cet6_trans_reader_v2";

  const defaultState = {
    activeId: DATA[0] ? DATA[0].id : "",
    theme: "light",
    tier: "both", // "basic" | "both" | "advanced"
    maskMode: "none", // "none" | "en" | "zh"
    showSentenceNums: false,
    read: {},
    bookmarked: {},
    starredVocab: {}
  };

  let state = loadState();
  let filteredList = DATA.slice();

  // Flashcard state
  let flashcardDeck = [];
  let flashcardIdx = 0;
  let flashcardFlipped = false;

  const $ = (id) => document.getElementById(id);

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem("cet6_trans_reader_v1");
      if (!raw) return structuredClone(defaultState);
      const parsed = JSON.parse(raw);
      return {
        ...structuredClone(defaultState),
        ...parsed,
        read: parsed.read || {},
        bookmarked: parsed.bookmarked || {},
        starredVocab: parsed.starredVocab || {}
      };
    } catch {
      return structuredClone(defaultState);
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage quota issues
    }
  }

  function countWords(text) {
    const trimmed = (text || "").trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).filter(Boolean).length;
  }

  function vocabKey(kw) {
    return `${kw.zh}__${kw.en}`;
  }

  function getActiveItem() {
    return DATA.find((d) => d.id === state.activeId) || DATA[0] || null;
  }

  function speakText(text) {
    if (!("speechSynthesis" in window)) {
      alert("当前浏览器不支持语音朗读功能。");
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "en-US";
    utter.rate = 0.95;
    window.speechSynthesis.speak(utter);
  }

  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme);
    $("themeIcon").textContent = state.theme === "dark" ? "☀️" : "🌙";
  }

  function populateFilterOptions() {
    const years = [...new Set(DATA.map((d) => d.year))].sort((a, b) => b - a);
    const topics = [...new Set(DATA.map((d) => d.topic))];

    const yearSel = $("filterYear");
    years.forEach((y) => {
      const opt = document.createElement("option");
      opt.value = String(y);
      opt.textContent = `${y} 年`;
      yearSel.appendChild(opt);
    });

    [$("filterTopic"), $("vocabTopicFilter")].forEach((sel) => {
      topics.forEach((t) => {
        const opt = document.createElement("option");
        opt.value = t;
        opt.textContent = t;
        sel.appendChild(opt);
      });
    });
  }

  function applyFilters() {
    const q = $("searchInput").value.trim().toLowerCase();
    const year = $("filterYear").value;
    const topic = $("filterTopic").value;
    const diff = $("filterDifficulty").value;
    const status = $("filterStatus").value;

    const hasActiveFilter = q || year !== "all" || topic !== "all" || diff !== "all" || status !== "all";
    $("btnResetFilters").style.display = hasActiveFilter ? "inline" : "none";

    filteredList = DATA.filter((item) => {
      if (year !== "all" && String(item.year) !== year) return false;
      if (topic !== "all" && item.topic !== topic) return false;
      if (diff !== "all" && item.difficulty !== diff) return false;

      const isRead = !!state.read[item.id];
      const isBookmarked = !!state.bookmarked[item.id];

      if (status === "unread" && isRead) return false;
      if (status === "read" && !isRead) return false;
      if (status === "bookmarked" && !isBookmarked) return false;

      if (q) {
        const hay = [
          item.title,
          item.topic,
          item.prompt,
          item.reference,
          item.reference_basic || "",
          ...(item.keywords || []).map((k) => `${k.zh} ${k.en} ${k.en_basic || ""}`)
        ].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    $("filteredCount").textContent = `共 ${filteredList.length} / ${DATA.length} 篇`;
    renderQuestionList();
  }

  function renderQuestionList() {
    const container = $("questionList");
    container.innerHTML = "";

    if (filteredList.length === 0) {
      const empty = document.createElement("div");
      empty.style.padding = "24px 12px";
      empty.style.textAlign = "center";
      empty.style.color = "var(--text-muted)";
      empty.style.fontSize = "13px";
      empty.textContent = "没有找到匹配的真题，尝试调整筛选条件。";
      container.appendChild(empty);
      return;
    }

    filteredList.forEach((item) => {
      const btn = document.createElement("button");
      btn.className = "q-item" + (item.id === state.activeId ? " active" : "");
      btn.type = "button";

      const isRead = !!state.read[item.id];
      const isBookmarked = !!state.bookmarked[item.id];

      const top = document.createElement("div");
      top.className = "q-item-top";

      const title = document.createElement("span");
      title.className = "q-item-title";
      title.textContent = `${item.year}-${item.month} · ${item.set_label}`;

      const badges = document.createElement("span");
      badges.className = "q-item-badges";
      if (isBookmarked) {
        const star = document.createElement("span");
        star.textContent = "★";
        star.style.color = "var(--amber)";
        badges.appendChild(star);
      }
      const dot = document.createElement("span");
      dot.className = "status-dot" + (isRead ? " mastered" : "");
      dot.title = isRead ? "已读" : "未读";
      badges.appendChild(dot);

      top.appendChild(title);
      top.appendChild(badges);

      const snippet = document.createElement("div");
      snippet.className = "q-item-snippet";
      snippet.textContent = item.prompt;

      const meta = document.createElement("div");
      meta.className = "q-item-meta";
      meta.textContent = `${item.topic} · ${item.difficulty}`;

      btn.appendChild(top);
      btn.appendChild(snippet);
      btn.appendChild(meta);

      btn.addEventListener("click", () => {
        selectQuestion(item.id);
        closeMobileSidebar();
      });

      container.appendChild(btn);
    });
  }

  function updateGlobalProgress() {
    const readCount = DATA.filter((d) => state.read[d.id]).length;
    const pct = DATA.length ? Math.round((readCount / DATA.length) * 100) : 0;
    $("topProgressFill").style.width = `${pct}%`;
    $("topProgressLabel").textContent = `${readCount} / ${DATA.length} 已读`;

    const starredCount = Object.values(state.starredVocab).filter(Boolean).length;
    $("badgeStarredVocab").textContent = String(starredCount);
  }

  function selectQuestion(id) {
    state.activeId = id;
    saveState();
    renderActiveQuestion();
    renderQuestionList();
    const canvas = document.querySelector(".study-canvas");
    if (canvas) canvas.scrollTop = 0;
  }

  function applyMaskClass(el, shouldMask) {
    el.classList.remove("is-masked", "revealed");
    if (shouldMask) {
      el.classList.add("is-masked");
      el.onclick = () => el.classList.toggle("revealed");
    } else {
      el.onclick = null;
    }
  }

  function getSelectedReferenceText(item) {
    if (state.tier === "basic" && item.reference_basic) {
      return item.reference_basic;
    }
    return item.reference;
  }

  function renderActiveQuestion() {
    const item = getActiveItem();
    if (!item) return;

    $("examBadge").textContent = `${item.year}年${Number(item.month)}月 · ${item.set_label}`;
    $("examTopic").textContent = item.topic;
    $("examDifficulty").textContent = item.difficulty;
    $("examDifficulty").setAttribute("data-diff", item.difficulty);
    $("examPdfLink").href = `../cet6/${item.pdf_path}`;

    const bmBtn = $("btnBookmark");
    const isBm = !!state.bookmarked[item.id];
    bmBtn.textContent = isBm ? "★ 已收藏" : "☆ 收藏";
    bmBtn.classList.toggle("is-bookmarked", isBm);

    const rdBtn = $("btnMarkRead");
    const isRd = !!state.read[item.id];
    rdBtn.textContent = isRd ? "✓ 已读" : "✓ 标记已读";
    rdBtn.classList.toggle("is-active", isRd);

    document.querySelectorAll("[data-tier]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tier === state.tier);
    });

    document.querySelectorAll("[data-mask]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mask === state.maskMode);
    });

    const basicWords = countWords(item.reference_basic || "");
    const advWords = countWords(item.reference);
    const sentCount = (item.sentences || []).length;
    $("passageMeta").textContent = `${item.prompt.length} 字 · 基础 ${basicWords} 词 / 高分 ${advWords} 词 · ${sentCount} 句`;

    renderPromptAndRefs(item);

    const kws = item.keywords || [];
    $("kwCountLabel").textContent = `${kws.length} 条`;
    renderKeywords(item);
    renderBreakdown(item);

    const idx = filteredList.findIndex((d) => d.id === item.id);
    $("btnPrev").disabled = idx <= 0;
    $("btnNext").disabled = idx === -1 || idx >= filteredList.length - 1;
  }

  function buildRefTierCard(item, tierType) {
    const isBasic = tierType === "basic";
    const card = document.createElement("div");
    card.className = "ref-tier-card " + (isBasic ? "basic-card" : "adv-card");

    const head = document.createElement("div");
    head.className = "ref-tier-head";

    const label = document.createElement("span");
    const textStr = isBasic ? (item.reference_basic || item.reference) : item.reference;
    label.textContent = isBasic
      ? `基础保分版 · 9–11分档 (${countWords(textStr)} 词)`
      : `高分进阶版 · 13–15分档 (${countWords(textStr)} 词)`;

    const spk = document.createElement("button");
    spk.type = "button";
    spk.className = "bd-speak-btn";
    spk.textContent = "🔊 朗读";
    spk.addEventListener("click", (e) => {
      e.stopPropagation();
      speakText(textStr);
    });

    head.appendChild(label);
    head.appendChild(spk);

    const body = document.createElement("div");
    body.className = "ref-tier-body";

    if (state.showSentenceNums && Array.isArray(item.sentences) && item.sentences.length) {
      item.sentences.forEach((s, idx) => {
        const span = document.createElement("span");
        const num = document.createElement("span");
        num.className = "prompt-sent-num";
        num.textContent = String(idx + 1);
        span.appendChild(num);
        const sentText = isBasic ? (s.en_basic || s.en) : s.en;
        span.appendChild(document.createTextNode(sentText + " "));
        body.appendChild(span);
      });
    } else {
      body.textContent = textStr;
    }

    applyMaskClass(body, state.maskMode === "en");

    card.appendChild(head);
    card.appendChild(body);
    return card;
  }

  function renderPromptAndRefs(item) {
    const promptEl = $("promptContent");
    promptEl.innerHTML = "";

    if (state.showSentenceNums && Array.isArray(item.sentences) && item.sentences.length) {
      item.sentences.forEach((s, idx) => {
        const zhSpan = document.createElement("span");
        const num1 = document.createElement("span");
        num1.className = "prompt-sent-num";
        num1.textContent = String(idx + 1);
        zhSpan.appendChild(num1);
        zhSpan.appendChild(document.createTextNode(s.zh));
        promptEl.appendChild(zhSpan);
      });
    } else {
      promptEl.textContent = item.prompt;
    }

    $("zhMaskHint").hidden = state.maskMode !== "zh";
    $("enMaskHint").hidden = state.maskMode !== "en";
    applyMaskClass(promptEl, state.maskMode === "zh");

    const refWrap = $("refMultiWrap");
    refWrap.innerHTML = "";

    if (state.tier === "basic") {
      $("refColTitle").textContent = "基础保分版参考译文";
      refWrap.appendChild(buildRefTierCard(item, "basic"));
    } else if (state.tier === "advanced") {
      $("refColTitle").textContent = "高分进阶版参考译文";
      refWrap.appendChild(buildRefTierCard(item, "advanced"));
    } else {
      $("refColTitle").textContent = "分级参考译文（基础 + 高分）";
      refWrap.appendChild(buildRefTierCard(item, "basic"));
      refWrap.appendChild(buildRefTierCard(item, "advanced"));
    }
  }

  function renderKeywords(item) {
    const grid = $("hintsGrid");
    grid.innerHTML = "";

    (item.keywords || []).forEach((kw) => {
      const chip = document.createElement("div");
      chip.className = "hint-chip";
      chip.style.cursor = "default";

      const top = document.createElement("div");
      top.className = "hint-chip-top";

      const left = document.createElement("div");
      const zh = document.createElement("span");
      zh.className = "hint-zh";
      zh.textContent = kw.zh;
      const pos = document.createElement("span");
      pos.className = "hint-pos";
      pos.textContent = ` ${kw.pos || ""}`;
      left.appendChild(zh);
      left.appendChild(pos);

      const actions = document.createElement("div");
      actions.className = "hint-chip-actions";

      const spkBtn = document.createElement("button");
      spkBtn.type = "button";
      spkBtn.className = "star-mini-btn";
      spkBtn.textContent = "🔊";
      spkBtn.title = "朗读英文表达";
      spkBtn.addEventListener("click", () => speakText(state.tier === "basic" && kw.en_basic ? kw.en_basic : kw.en));

      const starBtn = document.createElement("button");
      starBtn.type = "button";
      const k = vocabKey(kw);
      const isStarred = !!state.starredVocab[k];
      starBtn.className = "star-mini-btn" + (isStarred ? " starred" : "");
      starBtn.textContent = isStarred ? "★" : "☆";
      starBtn.title = isStarred ? "从生词本移除" : "加入生词本";
      starBtn.addEventListener("click", () => {
        state.starredVocab[k] = !state.starredVocab[k];
        saveState();
        updateGlobalProgress();
        renderKeywords(item);
      });

      actions.appendChild(spkBtn);
      actions.appendChild(starBtn);
      top.appendChild(left);
      top.appendChild(actions);

      chip.appendChild(top);

      if (state.tier !== "advanced" && kw.en_basic) {
        const rBasic = document.createElement("div");
        rBasic.className = "hint-en-row";
        const pill = document.createElement("span");
        pill.className = "tier-pill basic";
        pill.textContent = "基础";
        const txt = document.createElement("span");
        txt.className = "hint-en-basic";
        txt.textContent = kw.en_basic;
        if (state.maskMode === "en") applyMaskClass(txt, true);
        rBasic.appendChild(pill);
        rBasic.appendChild(txt);
        chip.appendChild(rBasic);
      }

      if (state.tier !== "basic") {
        const rAdv = document.createElement("div");
        rAdv.className = "hint-en-row";
        const pill = document.createElement("span");
        pill.className = "tier-pill adv";
        pill.textContent = "高分";
        const txt = document.createElement("span");
        txt.className = "hint-en";
        txt.textContent = kw.en;
        if (state.maskMode === "en") applyMaskClass(txt, true);
        rAdv.appendChild(pill);
        rAdv.appendChild(txt);
        chip.appendChild(rAdv);
      }

      grid.appendChild(chip);
    });
  }

  function renderBreakdown(item) {
    const bdList = $("breakdownList");
    bdList.innerHTML = "";

    (item.sentences || []).forEach((s, idx) => {
      const card = document.createElement("div");
      card.className = "bd-item";

      const head = document.createElement("div");
      head.className = "bd-head";

      const zh = document.createElement("div");
      zh.className = "bd-zh";
      zh.textContent = `${idx + 1}. ${s.zh}`;
      if (state.maskMode === "zh") {
        applyMaskClass(zh, true);
      }

      head.appendChild(zh);
      card.appendChild(head);

      if (state.tier !== "advanced") {
        const rowB = document.createElement("div");
        rowB.className = "bd-tier-row";

        const pillB = document.createElement("span");
        pillB.className = "tier-pill basic";
        pillB.textContent = "基础";

        const textB = document.createElement("div");
        textB.className = "bd-tier-text basic-text";
        textB.textContent = s.en_basic || s.en;
        if (state.maskMode === "en") applyMaskClass(textB, true);

        const spkB = document.createElement("button");
        spkB.type = "button";
        spkB.className = "bd-speak-btn";
        spkB.textContent = "🔊";
        spkB.title = "朗读基础版";
        spkB.addEventListener("click", () => speakText(s.en_basic || s.en));

        rowB.appendChild(pillB);
        rowB.appendChild(textB);
        rowB.appendChild(spkB);
        card.appendChild(rowB);
      }

      if (state.tier !== "basic") {
        const rowA = document.createElement("div");
        rowA.className = "bd-tier-row";

        const pillA = document.createElement("span");
        pillA.className = "tier-pill adv";
        pillA.textContent = "高分";

        const textA = document.createElement("div");
        textA.className = "bd-tier-text adv-text";
        textA.textContent = s.en;
        if (state.maskMode === "en") applyMaskClass(textA, true);

        const spkA = document.createElement("button");
        spkA.type = "button";
        spkA.className = "bd-speak-btn";
        spkA.textContent = "🔊";
        spkA.title = "朗读高分版";
        spkA.addEventListener("click", () => speakText(s.en));

        rowA.appendChild(pillA);
        rowA.appendChild(textA);
        rowA.appendChild(spkA);
        card.appendChild(rowA);
      }

      const tip = document.createElement("div");
      tip.className = "bd-tip";
      tip.textContent = `要点解析：${s.tip}`;

      card.appendChild(tip);
      bdList.appendChild(card);
    });
  }

  // Vocab Hub
  function buildAllVocabList() {
    const items = [];
    DATA.forEach((d) => {
      (d.keywords || []).forEach((kw) => {
        items.push({
          ...kw,
          key: vocabKey(kw),
          topic: d.topic,
          examId: d.id,
          examLabel: `${d.year}-${d.month} ${d.set_label}`
        });
      });
    });
    return items;
  }

  function getFilteredVocab() {
    const q = $("vocabSearch").value.trim().toLowerCase();
    const topic = $("vocabTopicFilter").value;
    const starredOnly = $("vocabStarredOnly").checked;
    const all = buildAllVocabList();

    return all.filter((v) => {
      if (topic !== "all" && v.topic !== topic) return false;
      if (starredOnly && !state.starredVocab[v.key]) return false;
      if (q && !`${v.zh} ${v.en} ${v.en_basic || ""} ${v.topic}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function renderVocabHub() {
    const list = getFilteredVocab();
    $("vocabCountInfo").textContent = `当前显示 ${list.length} 条高频表达（词库总计 ${buildAllVocabList().length} 条）`;
    const grid = $("vocabGrid");
    grid.innerHTML = "";

    const slice = list.slice(0, 240);
    slice.forEach((v) => {
      const card = document.createElement("div");
      card.className = "vocab-card";

      const top = document.createElement("div");
      top.className = "vocab-card-top";

      const zh = document.createElement("div");
      zh.className = "vocab-card-zh";
      zh.textContent = v.zh;

      const star = document.createElement("button");
      star.type = "button";
      const isStarred = !!state.starredVocab[v.key];
      star.className = "star-mini-btn" + (isStarred ? " starred" : "");
      star.textContent = isStarred ? "★" : "☆";
      star.addEventListener("click", () => {
        state.starredVocab[v.key] = !state.starredVocab[v.key];
        saveState();
        updateGlobalProgress();
        renderVocabHub();
      });

      top.appendChild(zh);
      top.appendChild(star);

      card.appendChild(top);

      if (v.en_basic) {
        const bRow = document.createElement("div");
        bRow.className = "hint-en-row";
        bRow.innerHTML = `<span class="tier-pill basic">基础</span><span class="hint-en-basic"></span>`;
        bRow.querySelector(".hint-en-basic").textContent = v.en_basic;
        card.appendChild(bRow);
      }

      const aRow = document.createElement("div");
      aRow.className = "hint-en-row";
      aRow.innerHTML = `<span class="tier-pill adv">高分</span><span class="vocab-card-en"></span>`;
      aRow.querySelector(".vocab-card-en").textContent = `${v.pos ? v.pos + " " : ""}${v.en}`;
      card.appendChild(aRow);

      const foot = document.createElement("div");
      foot.className = "vocab-card-foot";

      const src = document.createElement("span");
      src.textContent = `${v.examLabel} · ${v.topic}`;

      const spk = document.createElement("button");
      spk.type = "button";
      spk.className = "link-btn";
      spk.textContent = "🔊 朗读";
      spk.addEventListener("click", () => speakText(v.en));

      foot.appendChild(src);
      foot.appendChild(spk);

      card.appendChild(foot);
      grid.appendChild(card);
    });

    if (list.length > 240) {
      const more = document.createElement("div");
      more.className = "muted-meta";
      more.style.gridColumn = "1 / -1";
      more.style.textAlign = "center";
      more.style.padding = "12px";
      more.textContent = `已展示前 240 条结果，请使用搜索或按题材筛选查看其余 ${list.length - 240} 条。`;
      grid.appendChild(more);
    }
  }

  // Flashcards
  function startFlashcards() {
    const list = getFilteredVocab();
    if (!list.length) {
      alert("当前筛选条件下没有词条可用于闪卡背诵。");
      return;
    }
    flashcardDeck = list.slice().sort(() => Math.random() - 0.5);
    flashcardIdx = 0;
    flashcardFlipped = false;
    $("flashcardStage").hidden = false;
    renderFlashcard();
  }

  function renderFlashcard() {
    const card = flashcardDeck[flashcardIdx];
    if (!card) return;
    $("flashcardCounter").textContent = `${flashcardIdx + 1} / ${flashcardDeck.length}`;
    $("fcTopic").textContent = card.topic;
    $("fcZh").textContent = card.zh;
    $("fcPos").textContent = card.pos || "";
    $("fcEn").textContent = `高分：${card.en}`;
    $("fcEnBasic").textContent = card.en_basic ? `基础：${card.en_basic}` : "";
    $("fcSource").textContent = `出处：${card.examLabel}`;
    $("flashcardBox").querySelector(".flashcard-back").hidden = !flashcardFlipped;
    $("flashcardBox").querySelector(".fc-hint").hidden = flashcardFlipped;

    const isStarred = !!state.starredVocab[card.key];
    $("btnFcStar").textContent = isStarred ? "★ 已在生词本" : "☆ 加入生词本";
  }

  // Stats & Matrix
  function renderStats() {
    const readCount = DATA.filter((d) => state.read[d.id]).length;
    const bmCount = DATA.filter((d) => state.bookmarked[d.id]).length;
    const starredWords = Object.values(state.starredVocab).filter(Boolean).length;
    const totalSentences = DATA.reduce((acc, d) => acc + (d.sentences ? d.sentences.length : 0), 0);

    $("statRead").textContent = `${readCount} / ${DATA.length}`;
    $("statReadSub").textContent = `阅读进度 ${DATA.length ? Math.round((readCount / DATA.length) * 100) : 0}%`;
    $("statBookmarked").textContent = String(bmCount);
    $("statStarredWords").textContent = String(starredWords);
    $("statTotalSentences").textContent = String(totalSentences);

    const topicMap = {};
    DATA.forEach((d) => {
      if (!topicMap[d.topic]) topicMap[d.topic] = { total: 0, done: 0 };
      topicMap[d.topic].total += 1;
      if (state.read[d.id]) topicMap[d.topic].done += 1;
    });

    const tpList = $("topicProgressList");
    tpList.innerHTML = "";
    Object.entries(topicMap).forEach(([topic, info]) => {
      const item = document.createElement("div");
      item.className = "tp-item";
      const pct = Math.round((info.done / info.total) * 100);
      item.innerHTML = `
        <div class="tp-head"><span></span><span>${info.done} / ${info.total} (${pct}%)</span></div>
        <div class="tp-bar"><div class="tp-fill" style="width:${pct}%"></div></div>
      `;
      item.querySelector(".tp-head span:first-child").textContent = topic;
      tpList.appendChild(item);
    });

    const byYear = {};
    DATA.forEach((d) => {
      if (!byYear[d.year]) byYear[d.year] = [];
      byYear[d.year].push(d);
    });

    const matrix = $("yearMatrix");
    matrix.innerHTML = "";
    Object.keys(byYear)
      .sort((a, b) => Number(b) - Number(a))
      .forEach((year) => {
        const row = document.createElement("div");
        row.className = "ym-row";

        const yrLabel = document.createElement("div");
        yrLabel.className = "ym-year";
        yrLabel.textContent = year;

        const cells = document.createElement("div");
        cells.className = "ym-cells";

        byYear[year].forEach((d) => {
          const btn = document.createElement("button");
          btn.type = "button";
          const isRead = !!state.read[d.id];
          btn.className = "ym-cell" + (isRead ? " mastered" : "");
          btn.textContent = `${Number(d.month)}月 ${d.set_label}`;
          btn.title = `${d.title} (${d.topic})`;
          btn.addEventListener("click", () => {
            switchView("reading");
            selectQuestion(d.id);
          });
          cells.appendChild(btn);
        });

        row.appendChild(yrLabel);
        row.appendChild(cells);
        matrix.appendChild(row);
      });
  }

  function switchView(viewName) {
    document.querySelectorAll(".nav-tab").forEach((t) => {
      t.classList.toggle("active", t.dataset.view === viewName);
    });
    $("viewReading").classList.toggle("active", viewName === "reading");
    $("viewVocab").classList.toggle("active", viewName === "vocab");
    $("viewStats").classList.toggle("active", viewName === "stats");

    if (viewName === "vocab") renderVocabHub();
    if (viewName === "stats") renderStats();
  }

  function closeMobileSidebar() {
    $("sidebar").classList.remove("open");
    $("sidebarBackdrop").classList.remove("open");
  }

  function bindEvents() {
    document.querySelectorAll(".nav-tab").forEach((tab) => {
      tab.addEventListener("click", () => switchView(tab.dataset.view));
    });

    $("btnToggleSidebar").addEventListener("click", () => {
      $("sidebar").classList.toggle("open");
      $("sidebarBackdrop").classList.toggle("open");
    });
    $("sidebarBackdrop").addEventListener("click", closeMobileSidebar);

    $("btnTheme").addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      applyTheme();
      saveState();
    });

    $("btnRandom").addEventListener("click", () => {
      const pool = DATA.filter((d) => !state.read[d.id]);
      const candidates = pool.length ? pool : DATA;
      if (!candidates.length) return;
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      switchView("reading");
      selectQuestion(pick.id);
    });

    ["searchInput", "filterYear", "filterTopic", "filterDifficulty", "filterStatus"].forEach((id) => {
      $(id).addEventListener("input", applyFilters);
      $(id).addEventListener("change", applyFilters);
    });

    $("btnResetFilters").addEventListener("click", () => {
      $("searchInput").value = "";
      $("filterYear").value = "all";
      $("filterTopic").value = "all";
      $("filterDifficulty").value = "all";
      $("filterStatus").value = "all";
      applyFilters();
    });

    document.querySelectorAll("[data-tier]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.tier = btn.dataset.tier;
        saveState();
        renderActiveQuestion();
      });
    });

    document.querySelectorAll("[data-mask]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.maskMode = btn.dataset.mask;
        saveState();
        renderActiveQuestion();
      });
    });

    $("toggleSentenceNums").checked = state.showSentenceNums;
    $("toggleSentenceNums").addEventListener("change", (e) => {
      state.showSentenceNums = e.target.checked;
      saveState();
      const item = getActiveItem();
      if (item) renderPromptAndRefs(item);
    });

    $("btnBookmark").addEventListener("click", () => {
      const item = getActiveItem();
      if (!item) return;
      state.bookmarked[item.id] = !state.bookmarked[item.id];
      saveState();
      renderActiveQuestion();
      renderQuestionList();
    });

    $("btnMarkRead").addEventListener("click", () => {
      const item = getActiveItem();
      if (!item) return;
      state.read[item.id] = !state.read[item.id];
      saveState();
      updateGlobalProgress();
      renderActiveQuestion();
      renderQuestionList();
    });

    $("btnPrev").addEventListener("click", () => {
      const item = getActiveItem();
      if (!item) return;
      const idx = filteredList.findIndex((d) => d.id === item.id);
      if (idx > 0) selectQuestion(filteredList[idx - 1].id);
    });

    $("btnNext").addEventListener("click", () => {
      const item = getActiveItem();
      if (!item) return;
      const idx = filteredList.findIndex((d) => d.id === item.id);
      if (idx >= 0 && idx < filteredList.length - 1) selectQuestion(filteredList[idx + 1].id);
    });

    $("btnCopyRef").addEventListener("click", async () => {
      const item = getActiveItem();
      if (!item) return;
      try {
        const textToCopy = state.tier === "both"
          ? `【基础保分版】\n${item.reference_basic || item.reference}\n\n【高分进阶版】\n${item.reference}`
          : getSelectedReferenceText(item);
        await navigator.clipboard.writeText(textToCopy);
        $("btnCopyRef").textContent = "✓ 已复制";
        setTimeout(() => { $("btnCopyRef").textContent = "📋 复制译文"; }, 1500);
      } catch {
        alert("复制失败，请手动选中复制。");
      }
    });

    $("btnSpeakRef").addEventListener("click", () => {
      const item = getActiveItem();
      if (item) speakText(getSelectedReferenceText(item));
    });

    ["vocabSearch", "vocabTopicFilter", "vocabStarredOnly"].forEach((id) => {
      $(id).addEventListener("input", renderVocabHub);
      $(id).addEventListener("change", renderVocabHub);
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
    $("btnFcStar").addEventListener("click", () => {
      const card = flashcardDeck[flashcardIdx];
      if (!card) return;
      state.starredVocab[card.key] = !state.starredVocab[card.key];
      saveState();
      updateGlobalProgress();
      renderFlashcard();
      renderVocabHub();
    });
    $("btnFcSpeak").addEventListener("click", () => {
      const card = flashcardDeck[flashcardIdx];
      if (card) speakText(card.en);
    });

    $("btnExportData").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cet6_reading_backup_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    $("inputImportData").addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          state = { ...structuredClone(defaultState), ...parsed };
          saveState();
          applyTheme();
          updateGlobalProgress();
          applyFilters();
          renderActiveQuestion();
          renderStats();
          alert("备份已成功恢复！");
        } catch {
          alert("导入失败：文件格式无效。");
        }
      };
      reader.readAsText(file);
    });
  }

  function init() {
    applyTheme();
    populateFilterOptions();
    bindEvents();
    updateGlobalProgress();
    applyFilters();
    renderActiveQuestion();
  }

  init();
})();
