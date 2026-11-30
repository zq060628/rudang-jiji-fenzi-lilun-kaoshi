"use strict";

const bank = JSON.parse(document.getElementById("question-bank").textContent);
const studyGuide = JSON.parse(document.getElementById("study-guide").textContent);
const questions = bank.questions;
const byId = new Map(questions.map(question => [question.id, question]));
const kinds = { single: "单选题", multiple: "多选题" };
const singleIds = questions.filter(question => question.kind === "single").map(question => question.id);
const multipleIds = questions.filter(question => question.kind === "multiple").map(question => question.id);
const scopes = { all: questions.map(question => question.id), single: singleIds, multiple: multipleIds };
const sheetSize = 30;
const referenceSize = 18;
const guideRoutes = { review: "#review", pitfalls: "#pitfalls" };
const storageKey = "party-school-quiz-20th/v1";
const main = document.getElementById("main");
const confirmation = document.getElementById("confirmation");
const storageStatus = document.getElementById("storage-status");

let storageAvailable = true;
const state = loadState();
let sheetPage = 0;
let reference = { query: "", kind: "all", page: 0 };
let configuringExam = false;
let guideReturn = null;
let onConfirm = null;

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved && saved.practice && saved.records && scopes[saved.scope]) return saved;
  } catch {
    storageAvailable = false;
  }
  return {
    route: "practice", scope: "all", order: "sequence",
    practice: {}, exam: null, wrong: null, records: {}
  };
}

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
    storageAvailable = true;
  } catch {
    storageAvailable = false;
  }
  storageStatus.dataset.saved = String(storageAvailable);
  storageStatus.textContent = storageAvailable ? "本地保存" : "进度仅本次有效";
}

function shuffle(ids) {
  const shuffled = ids.slice();
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swap]] = [shuffled[swap], shuffled[index]];
  }
  return shuffled;
}

function newSession(ids) {
  return { ids, index: 0, answers: {}, graded: {} };
}

function practiceKey() {
  return state.scope + "/" + state.order;
}

function newPracticeSession() {
  const ids = scopes[state.scope];
  return newSession(state.order === "random" ? shuffle(ids) : ids.slice());
}

function practiceSession() {
  return state.practice[practiceKey()] ??= newPracticeSession();
}

function pendingMistakes() {
  return questions.filter(question => state.records[question.id] === false).map(question => question.id);
}

function enterWrongBook() {
  const pending = pendingMistakes();
  if (!pending.length) {
    state.wrong = null;
    return;
  }
  if (!state.wrong) {
    state.wrong = newSession(pending);
    return;
  }
  const existing = new Set(state.wrong.ids);
  for (const id of pending) {
    if (!existing.has(id)) state.wrong.ids.push(id);
  }
}

function activeSession() {
  switch (state.route) {
    case "practice": return practiceSession();
    case "exam": return configuringExam ? null : state.exam;
    case "wrong": return state.wrong;
    default: return null;
  }
}

function escapeHtml(value) {
  const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value).replace(/[&<>"']/g, character => entities[character]);
}

function renderNavigation() {
  const activeRoute = state.route === "pitfalls" ? "review" : state.route;
  document.querySelectorAll(".nav-button").forEach(button => {
    if (button.dataset.route === activeRoute) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  const badge = document.querySelector(".nav-count");
  const count = pendingMistakes().length;
  badge.textContent = count;
  badge.hidden = count === 0;
}

function showMainTop() {
  window.scrollTo(0, 0);
  main.querySelector("h1")?.focus({ preventScroll: true });
}

function guideRouteFromHash() {
  return Object.keys(guideRoutes).find(route => guideRoutes[route] === location.hash);
}

function navigate(route) {
  const hash = guideRoutes[route] ?? "";
  if ((hash || guideRouteFromHash()) && location.hash !== hash) {
    const url = new URL(location.href);
    url.hash = hash;
    history.replaceState(null, "", url);
  }
  state.route = route;
  configuringExam = false;
  if (route === "wrong") enterWrongBook();
  sheetPage = Math.floor((activeSession()?.index ?? 0) / sheetSize);
  render();
  save();
  showMainTop();
}

function pageHeader(title, subtitle, metrics = []) {
  const stats = metrics.map(([label, value, id]) =>
    `<div class="metric"><strong${id ? ` id="${id}"` : ""}>${value}</strong><span>${label}</span></div>`
  ).join("");
  return `<header class="page-head">
    <div><h1 tabindex="-1">${title}</h1>${subtitle ? `<p>${subtitle}</p>` : ""}</div>
    ${stats ? `<div class="page-summary">${stats}</div>` : ""}
  </header>`;
}

function action(label, name, { appearance = "", disabled = false, value = "", id = "" } = {}) {
  return `<button type="button" class="btn ${appearance}" data-action="${name}" data-value="${value}"${id ? ` id="${id}"` : ""}${disabled ? " disabled" : ""}>${label}</button>`;
}

function statusOf(session, id) {
  const choice = session.answers[id];
  if (session.graded[id] || session.finished) {
    if (!choice) return "blank";
    return choice === byId.get(id).key ? "right" : "wrong";
  }
  return choice ? "selected" : "blank";
}

function tally(session) {
  let answered = 0;
  let graded = 0;
  let correct = 0;
  for (const id of session.ids) {
    if (session.answers[id]) answered += 1;
    if (session.graded[id] || session.finished) {
      graded += 1;
      if (session.answers[id] === byId.get(id).key) correct += 1;
    }
  }
  return { answered, graded, correct, total: session.ids.length };
}

function referencesFor(refs) {
  return `<div class="evidence">${refs.map(([sourceKey, section]) => {
    const [title, url] = bank.sources[sourceKey];
    const label = section ? `${title} · ${section}` : title;
    return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`;
  }).join("")}</div>`;
}

function choiceMarkup(question, picks, reveal) {
  const multiple = question.kind === "multiple";
  return question.options.map((option, index) => {
    const letter = "ABCD"[index];
    const checked = picks.includes(letter);
    const correct = reveal && question.key.includes(letter);
    const wrong = reveal && checked && !correct;
    const flag = correct ? "正确选项" : wrong ? "选错" : "";
    return `<label class="choice">
      <input class="choice-input sr-only" type="${multiple ? "checkbox" : "radio"}" name="choice" value="${letter}"${checked ? " checked" : ""}${reveal ? " disabled" : ""}>
      <span class="choice-body ${multiple ? "multiple" : ""} ${correct ? "is-right" : wrong ? "is-wrong" : ""}">
        <span class="letter">${letter}</span>
        <span class="choice-text">${escapeHtml(option)}</span>
        ${flag ? `<span class="choice-flag">${flag}</span>` : ""}
      </span>
    </label>`;
  }).join("");
}

function renderQuestion(session, exam) {
  const { index, ids } = session;
  const question = byId.get(ids[index]);
  const picks = session.answers[question.id] ?? "";
  const reveal = Boolean(session.graded[question.id] || session.finished);
  const right = picks === question.key;
  const hasNext = index < ids.length - 1;
  const selectionHint = question.kind === "single" ? "请选择 1 项。" : "可选多项，选全且选对才得分。";
  const feedback = reveal ? `<div class="feedback${right ? "" : " wrong"}" id="feedback" tabindex="-1" role="status">
    <strong>${right ? "回答正确" : picks ? "回答错误" : "本题未作答"}</strong>
    <p>参考答案 ${[...question.key].join("、")}${picks && !right ? `　·　你的选择 ${[...picks].join("、")}` : ""}</p>
    ${question.note ? `<p>${escapeHtml(question.note)}</p>` : ""}
    ${referencesFor(question.refs)}
  </div>` : "";
  const submit = exam ? "" : reveal
    ? action("重新作答", "retry-question", { appearance: "quiet" })
    : action("确认答案", "grade", { appearance: "primary", id: "grade-answer", disabled: !picks });
  const next = exam && !session.finished && !hasNext
    ? action("交卷", "submit-exam", { appearance: "primary" })
    : action("下一题 →", "next", { appearance: reveal && hasNext ? "primary" : "", disabled: !hasNext });
  return `<article class="card question-card" aria-labelledby="question-title">
    <div class="q-meta">
      <span class="q-tag ${question.kind}">${kinds[question.kind]}</span>
      <span class="q-index">原题第 ${question.number} 题</span>
    </div>
    <h2 class="q-title" id="question-title" tabindex="-1">${escapeHtml(question.text)}</h2>
    ${reveal ? "" : `<p class="hint" id="selection-hint">${selectionHint}</p>`}
    <fieldset class="choice-list" aria-labelledby="question-title"${reveal ? "" : ' aria-describedby="selection-hint"'}>
      ${choiceMarkup(question, picks, reveal)}
    </fieldset>
    ${feedback}
    <div class="q-actions">
      ${action("← 上一题", "prev", { disabled: index === 0 })}
      <div class="action-group">${submit}${next}</div>
    </div>
  </article>`;
}

function segments(label, name, entries, current) {
  return `<div class="segments" role="group" aria-label="${label}">
    ${entries.map(([value, caption]) => `<button type="button" class="segment" data-action="${name}" data-value="${value}" aria-pressed="${current === value}"${current === value ? ' data-selected=""' : ""}>${caption}</button>`).join("")}
  </div>`;
}

function practiceSettings() {
  return `<section class="card panel">
    <h2>练习设置</h2>
    ${segments("题型", "scope", [["all", "全部"], ["single", "单选"], ["multiple", "多选"]], state.scope)}
    ${segments("出题顺序", "order", [["sequence", "按原顺序"], ["random", "随机排序"]], state.order)}
    ${action("重新开始本组", "restart-practice", { appearance: "quiet wide" })}
  </section>`;
}

function sheetContent(session) {
  const pages = Math.ceil(session.ids.length / sheetSize);
  const start = sheetPage * sheetSize;
  const statusLabels = { blank: "未答", selected: "已选", right: "答对", wrong: "答错" };
  const buttons = session.ids.slice(start, start + sheetSize).map((id, offset) => {
    const position = start + offset;
    const question = byId.get(id);
    const status = statusOf(session, id);
    const current = position === session.index ? ' aria-current="step"' : "";
    const label = `第 ${position + 1} 题，${kinds[question.kind]}原题第 ${question.number} 题，${statusLabels[status]}`;
    return `<button type="button" class="q-tile ${status}" title="${label}" aria-label="${label}" data-action="jump" data-value="${position}"${current}>${position + 1}</button>`;
  }).join("");
  const activeExam = state.route === "exam" && !session.finished;
  return `<div class="panel-title"><h2>答题卡</h2><span>第 ${session.index + 1} / ${session.ids.length} 题</span></div>
    <div class="sheet-grid">${buttons}</div>
    <p class="legend"><span><i></i>未答</span>${session.finished ? "" : '<span><i class="selected"></i>已选</span>'}${activeExam ? "" : '<span><i class="done"></i>答对</span><span><i class="missed"></i>答错</span>'}</p>
    ${pages > 1 ? `<div class="page-nav">
      ${action("上页", "sheet-page", { appearance: "small", value: sheetPage - 1, disabled: sheetPage === 0 })}
      <span>${sheetPage + 1} / ${pages} 页</span>
      ${action("下页", "sheet-page", { appearance: "small", value: sheetPage + 1, disabled: sheetPage >= pages - 1 })}
    </div>` : ""}
    ${activeExam ? action("交卷", "submit-exam", { appearance: "primary wide" }) : ""}`;
}

function scoreOf({ correct, total }) {
  return (correct / total * 100).toFixed(1).replace(/\.0$/, "");
}

function renderSession(session) {
  const exam = state.route === "exam";
  const wrong = state.route === "wrong";
  const stats = tally(session);
  const isFinished = exam && session.finished;
  const title = exam ? isFinished ? "考试结果" : "模拟考试"
    : wrong ? "错题本" : state.order === "sequence" ? "顺序练习" : "随机练习";
  const subtitle = exam ? isFinished ? "逐题查看答案与用到的条文。" : "交卷后查看得分和答案。"
    : wrong ? "答对这道题后，会从待复习错题中移除。" : "二十大题库 · 选好后确认答案";
  let metrics = [["已判题", `${stats.graded} / ${stats.total}`], ["答对", stats.correct]];
  if (wrong) metrics = [["待复习", pendingMistakes().length], ["本次答对", stats.correct]];
  if (exam && !isFinished) metrics = [["已作答", `${stats.answered} / ${stats.total}`, "exam-answered"],
    ["剩余时间", timeLeft(session), "exam-clock"]];
  if (isFinished) metrics = [["得分", scoreOf(stats)], ["答对", `${stats.correct} / ${stats.total}`]];
  const progress = exam ? stats.answered : stats.graded;
  const aside = exam ? "" : wrong ? `<section class="card panel">
    <h2>错题重练</h2>
    <p>待复习 ${pendingMistakes().length} 题</p>
    ${action("重练待复习题", "restart-wrong", { appearance: "wide", disabled: pendingMistakes().length === 0 })}
  </section>` : practiceSettings();
  const result = isFinished ? `<section class="card exam-result">
    <p>${session.finished.expired ? "时间到，已自动交卷。　" : ""}答对 <strong>${stats.correct}</strong> 题　答错 <strong>${stats.answered - stats.correct}</strong> 题　未答 <strong>${stats.total - stats.answered}</strong> 题</p>
    <div class="action-group" style="margin-top:10px">
      <button class="btn small" type="button" data-route="wrong">去错题本</button>
      ${action("再考一次", "configure-exam", { appearance: "small quiet" })}
    </div>
  </section>` : "";
  main.innerHTML = pageHeader(title, subtitle, metrics) + result + `
    <progress class="progress" id="session-progress" aria-label="本次答题进度" value="${progress}" max="${stats.total}"></progress>
    <div class="workspace-grid">
      ${renderQuestion(session, exam)}
      <aside class="aside" aria-label="练习设置与答题卡">
        ${aside}
        <section class="card panel" id="answer-sheet">${sheetContent(session)}</section>
      </aside>
    </div>`;
}

function renderExamSetup() {
  const config = state.exam?.config ?? { single: 30, multiple: 10, minutes: 30 };
  const durations = [[0, "不限时"], [15, "15 分钟"], [30, "30 分钟"], [45, "45 分钟"], [60, "60 分钟"]];
  main.innerHTML = pageHeader("模拟考试", "从题库随机抽题，交卷后统一判分。") + `
    <section class="card card-narrow">
      <h2>组卷设置</h2>
      <form id="exam-form">
        <div class="form-grid">
          <label class="form-field">单选题数量
            <input name="single" class="field" type="number" min="0" max="${singleIds.length}" value="${config.single}" required>
            <span>最多 ${singleIds.length} 题</span>
          </label>
          <label class="form-field">多选题数量
            <input name="multiple" class="field" type="number" min="0" max="${multipleIds.length}" value="${config.multiple}" required>
            <span>最多 ${multipleIds.length} 题</span>
          </label>
          <label class="form-field">考试时长
            <select name="minutes" class="field">${durations.map(([minutes, label]) => `<option value="${minutes}"${config.minutes === minutes ? " selected" : ""}>${label}</option>`).join("")}</select>
          </label>
        </div>
        <p class="hint">满分 100 分，每题等分。多选须选全且选对，未作答记为失分。</p>
        <p class="form-error" id="exam-error" role="alert" hidden>请至少抽取 1 道题。</p>
        <div class="action-group" style="margin-top:16px">
          <button type="submit" class="btn primary">开始考试</button>
          ${state.exam?.finished ? action("返回成绩", "return-result", { appearance: "quiet" }) : ""}
        </div>
      </form>
    </section>`;
}

function renderWrongEmpty() {
  main.innerHTML = pageHeader("错题本", "答错的题会自动加入这里。") + `
    <section class="card card-narrow">
      <h2>暂无待复习错题</h2>
      <p>开始练习或完成一场模拟考试后，可以回来重练答错的题。</p>
      <div class="action-group"><button class="btn primary" type="button" data-route="practice">去练习</button></div>
    </section>`;
}

function referenceRows() {
  const query = reference.query.trim().toLowerCase();
  const numberQuery = query.match(/^(?:第\s*)?(\d+)(?:\s*题)?$/);
  const matches = questions.filter(question => {
    if (reference.kind !== "all" && question.kind !== reference.kind) return false;
    if (numberQuery) return question.number === Number(numberQuery[1]);
    return !query || question.text.toLowerCase().includes(query) ||
      question.options.some(option => option.toLowerCase().includes(query));
  });
  const pageCount = Math.max(1, Math.ceil(matches.length / referenceSize));
  reference.page = Math.max(0, Math.min(reference.page, pageCount - 1));
  const start = reference.page * referenceSize;
  const items = matches.slice(start, start + referenceSize).map(question => {
    const options = question.options.map((option, index) => {
      const letter = "ABCD"[index];
      const correct = question.key.includes(letter);
      return `<p${correct ? ' class="right-option"' : ""}>${letter}. ${escapeHtml(option)}${correct ? ' <span class="sr-only">（正确选项）</span>' : ""}</p>`;
    }).join("");
    return `<details class="ref-item">
      <summary><span class="ref-id">${kinds[question.kind]} ${question.number}</span><span>${escapeHtml(question.text)}</span><span class="ref-key">${question.key}</span></summary>
      <div class="ref-detail">
        ${options}
        ${question.note ? `<p>${escapeHtml(question.note)}</p>` : ""}
        ${referencesFor(question.refs)}
      </div>
    </details>`;
  }).join("");
  document.getElementById("reference-count").textContent = `${matches.length} 题${matches.length ? `　·　点击题目展开选项与依据` : "符合搜索条件"}`;
  document.getElementById("reference-list").innerHTML = items || "<p>未找到题目。可以换个关键词或选择全部题型。</p>";
  document.getElementById("reference-pages").innerHTML = pageCount < 2 ? "" : `
    ${action("← 上一页", "ref-page", { appearance: "small", value: reference.page - 1, disabled: reference.page === 0 })}
    <span>${reference.page + 1} / ${pageCount} 页</span>
    ${action("下一页 →", "ref-page", { appearance: "small", value: reference.page + 1, disabled: reference.page === pageCount - 1 })}`;
}

function renderReference() {
  const returnLabel = guideReturn?.route === "pitfalls" ? "返回易错辨析" : "返回复习提纲";
  main.innerHTML = pageHeader("参考答案", "按原题号或关键词查找。") + `
    <section class="card reference" aria-label="题库答案查询">
      ${guideReturn ? `<div class="reference-return">${action(returnLabel, "guide-return", { appearance: "small" })}</div>` : ""}
      <div class="search-bar">
        <input type="search" class="field" id="reference-search" aria-label="搜索题号、题干或选项" placeholder="搜索题号、题干或选项" value="${escapeHtml(reference.query)}">
        <select class="field" id="reference-type" aria-label="按题型筛选">
          ${[["all", "全部题型"], ["single", "单选题"], ["multiple", "多选题"]].map(([value, label]) =>
            `<option value="${value}"${reference.kind === value ? " selected" : ""}>${label}</option>`).join("")}
        </select>
      </div>
      <p id="reference-count" class="search-count" role="status"></p>
      <div id="reference-list"></div>
      <div id="reference-pages" class="page-nav"></div>
      <p class="source-title">原题来源 《${escapeHtml(bank.name.replace(/\.docx$/, ""))}》</p>
    </section>`;
  referenceRows();
}

function guideExamples(ids = []) {
  if (ids.length === 0) return "";
  const buttons = ids.map(id => {
    const question = byId.get(id);
    const kind = question.kind === "single" ? "单选" : "多选";
    return action(`${kind} ${question.number}`, "guide-example", { appearance: "small", value: id });
  });
  return `<div class="guide-examples"><span>看原题</span>${buttons.join("")}</div>`;
}

function studyNavigation() {
  const choices = [["review", "知识点与技巧"], ["pitfalls", "易错辨析"]];
  const links = choices.map(([route, label]) =>
    `<button type="button" class="btn" data-route="${route}"${state.route === route ? ' aria-current="page"' : ""}>${label}</button>`
  ).join("");
  return `<nav class="study-nav" aria-label="复习资料">${links}</nav>`;
}

function guideLayout(entries, content, label) {
  const toc = entries.map(([id, title]) =>
    action(escapeHtml(title), "guide-jump", { appearance: "quiet", value: id })
  ).join("");
  return `${studyNavigation()}
    <div class="guide-layout">
      <aside class="card panel guide-toc">
        <h2>目录</h2>
        <nav aria-label="${label}">${toc}</nav>
      </aside>
      <div class="guide-content">${content}</div>
    </div>`;
}

function renderGuide() {
  const tips = studyGuide.tips.map(tip => `
    <div class="guide-point">
      <dt>${escapeHtml(tip.title)}</dt>
      <dd>${escapeHtml(tip.text)}${guideExamples(tip.examples)}</dd>
    </div>`).join("");
  const toc = [["guide-tips", "答题技巧"], ...studyGuide.topics.map(topic => [`guide-${topic.id}`, topic.title])];
  const chapters = studyGuide.topics.map(topic => `
    <section class="card guide-section" id="guide-${topic.id}">
      <h2 tabindex="-1">${escapeHtml(topic.title)}</h2>
      <dl class="guide-points">
        ${topic.rows.map(([term, text]) => `<div class="guide-point"><dt>${escapeHtml(term)}</dt><dd>${escapeHtml(text)}</dd></div>`).join("")}
      </dl>
      ${guideExamples(topic.examples)}
      ${referencesFor(topic.refs)}
    </section>`).join("");
  const content = `<section class="card guide-section" id="guide-tips">
    <h2 tabindex="-1">答题技巧</h2>
    <dl class="guide-points">${tips}</dl>
  </section>${chapters}`;
  main.innerHTML = pageHeader("知识点与答题技巧", "按二十大题库版本整理。点击题号可查看原题、答案和依据。") +
    guideLayout(toc, content, "复习提纲目录");
}

function renderPitfalls() {
  const groups = studyGuide.pitfalls;
  const toc = groups.map(group => [`pitfalls-${group.id}`, group.title]);
  const total = groups.reduce((sum, group) => sum + group.items.length, 0);
  const chapters = groups.map(group => `
    <section class="card guide-section" id="pitfalls-${group.id}">
      <h2 tabindex="-1">${escapeHtml(group.title)}</h2>
      ${group.items.map(item => `<article class="pitfall-entry">
        <h3>${escapeHtml(item.title)}</h3>
        <dl class="pitfall-pairs" data-pairs="${item.pairs.length}">
          ${item.pairs.map(([label, text]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(text)}</dd></div>`).join("")}
        </dl>
        <p class="pitfall-cue"><strong>做题提示</strong>${escapeHtml(item.cue)}</p>
        ${guideExamples(item.examples)}
      </article>`).join("")}
      ${referencesFor(group.refs)}
    </section>`).join("");
  main.innerHTML = pageHeader("易错点与易混辨析", `${groups.length} 类 ${total} 组，按二十大题库整理。点题号可核对原题。`) +
    guideLayout(toc, chapters, "易错辨析目录");
}

function showGuideSection(id) {
  const section = document.getElementById(id);
  if (!section) return;
  section.scrollIntoView({ block: "start" });
  section.querySelector("h2")?.focus({ preventScroll: true });
}

function render() {
  renderNavigation();
  if (state.route === "reference") {
    renderReference();
    return;
  }
  if (state.route === "review") {
    renderGuide();
    return;
  }
  if (state.route === "pitfalls") {
    renderPitfalls();
    return;
  }
  const session = activeSession();
  if (session) renderSession(session);
  else if (state.route === "exam") renderExamSetup();
  else renderWrongEmpty();
}

function focusQuestion() {
  const heading = document.getElementById("question-title");
  heading?.focus({ preventScroll: true });
  const card = main.querySelector(".question-card");
  if (card?.getBoundingClientRect().top < 0 || heading?.getBoundingClientRect().bottom > innerHeight) {
    card.scrollIntoView({ block: "start" });
  }
}

function goTo(session, position) {
  if (position < 0 || position >= session.ids.length) return;
  session.index = position;
  sheetPage = Math.floor(position / sheetSize);
  render();
  save();
  focusQuestion();
}

function refreshSheet(focusAction) {
  const sheet = document.getElementById("answer-sheet");
  if (!sheet) return;
  sheet.innerHTML = sheetContent(activeSession());
  if (focusAction) (sheet.querySelector(`[data-action="${focusAction}"]:not(:disabled)`) ?? sheet.querySelector(".q-tile"))?.focus();
}

function gradePractice(session) {
  const id = session.ids[session.index];
  const picks = session.answers[id];
  if (!picks || session.graded[id] || state.route === "exam") return;
  session.graded[id] = true;
  state.records[id] = picks === byId.get(id).key;
  render();
  save();
  document.getElementById("feedback")?.focus();
}

function timeLeft(exam) {
  if (!exam.deadline) return "不限时";
  const seconds = Math.max(0, Math.ceil((exam.deadline - Date.now()) / 1000));
  const minutes = String(Math.floor(seconds / 60)).padStart(2, "0");
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

function confirmAction(title, message, label, callback) {
  document.getElementById("confirm-title").textContent = title;
  document.getElementById("confirm-text").textContent = message;
  document.getElementById("confirm-button").textContent = label;
  onConfirm = callback;
  confirmation.returnValue = "cancel";
  confirmation.showModal();
}

confirmation.addEventListener("close", () => {
  const callback = onConfirm;
  onConfirm = null;
  if (confirmation.returnValue === "ok") callback?.();
});

function finishExam(expired) {
  const exam = state.exam;
  if (!exam || exam.finished) return;
  exam.finished = { expired };
  exam.index = 0;
  for (const id of exam.ids) state.records[id] = exam.answers[id] === byId.get(id).key;
  if (state.route === "exam") {
    if (confirmation.open) confirmation.close("cancel");
    sheetPage = 0;
    render();
    showMainTop();
  } else {
    renderNavigation();
  }
  save();
}

function submitExam() {
  const exam = state.exam;
  if (!exam || exam.finished) return;
  const { total, answered } = tally(exam);
  const unfinished = total - answered;
  const message = unfinished
    ? `还有 ${unfinished} 道题未作答，交卷后将按失分处理。`
    : "交卷后会显示成绩和逐题答案。";
  confirmAction("确认交卷", message, "交卷并查看成绩", () => {
    finishExam(Boolean(exam.deadline && exam.deadline <= Date.now()));
  });
}

function syncClock() {
  const exam = state.exam;
  if (!exam || !exam.deadline || exam.finished) return;
  if (exam.deadline <= Date.now()) {
    finishExam(true);
    return;
  }
  const clock = document.getElementById("exam-clock");
  if (clock) clock.textContent = timeLeft(exam);
}

document.addEventListener("click", event => {
  const routeButton = event.target.closest("[data-route]");
  if (routeButton) {
    guideReturn = null;
    navigate(routeButton.dataset.route);
    return;
  }
  const button = event.target.closest("[data-action]");
  if (!button || button.disabled) return;
  const { action: command, value } = button.dataset;
  const session = activeSession();
  switch (command) {
    case "scope":
    case "order":
      if (state[command] === value) return;
      state[command] = value;
      sheetPage = Math.floor(practiceSession().index / sheetSize);
      render();
      save();
      main.querySelector(`[data-action="${command}"][data-selected]`)?.focus();
      break;
    case "prev": goTo(session, session.index - 1); break;
    case "next": goTo(session, session.index + 1); break;
    case "jump": goTo(session, Number(value)); break;
    case "sheet-page":
      sheetPage = Number(value);
      refreshSheet("sheet-page");
      break;
    case "grade": gradePractice(session); break;
    case "retry-question": {
      const id = session.ids[session.index];
      delete session.answers[id];
      delete session.graded[id];
      render();
      save();
      focusQuestion();
      break;
    }
    case "restart-practice":
      confirmAction("重新开始这一组", "这一组的答题进度会清空。", "重新开始", () => {
        state.practice[practiceKey()] = newPracticeSession();
        sheetPage = 0;
        render();
        save();
        showMainTop();
      });
      break;
    case "restart-wrong":
      state.wrong = newSession(pendingMistakes());
      sheetPage = 0;
      render();
      save();
      showMainTop();
      break;
    case "configure-exam":
    case "return-result":
      configuringExam = command === "configure-exam";
      render();
      showMainTop();
      break;
    case "submit-exam": submitExam(); break;
    case "ref-page":
      reference.page = Number(value);
      referenceRows();
      document.getElementById("reference-search").focus();
      break;
    case "guide-jump": showGuideSection(value); break;
    case "guide-example": {
      const question = byId.get(value);
      if (!question) return;
      guideReturn = { route: state.route, section: button.closest(".guide-section")?.id };
      reference = { query: String(question.number), kind: question.kind, page: 0 };
      navigate("reference");
      const item = document.querySelector(".ref-item");
      if (item) {
        item.open = true;
        item.querySelector("summary").focus({ preventScroll: true });
      }
      break;
    }
    case "guide-return": {
      if (!guideReturn) return;
      const { route, section } = guideReturn;
      guideReturn = null;
      navigate(route);
      showGuideSection(section);
      break;
    }
  }
});

document.addEventListener("change", event => {
  if (event.target.id === "reference-type") {
    reference.kind = event.target.value;
    reference.page = 0;
    referenceRows();
    return;
  }
  if (event.target.name !== "choice") return;
  const session = activeSession();
  const id = session.ids[session.index];
  const choices = main.querySelectorAll(".choice-input:checked");
  const picks = Array.from(choices, input => input.value).join("");
  if (picks) session.answers[id] = picks;
  else delete session.answers[id];
  const gradeButton = document.getElementById("grade-answer");
  if (gradeButton) gradeButton.disabled = !picks;
  if (state.route === "exam") {
    const { answered, total } = tally(session);
    document.getElementById("exam-answered").textContent = `${answered} / ${total}`;
    document.getElementById("session-progress").value = answered;
  }
  refreshSheet();
  save();
});

document.addEventListener("input", event => {
  if (event.target.id !== "reference-search") return;
  reference.query = event.target.value;
  reference.page = 0;
  referenceRows();
});

document.addEventListener("submit", event => {
  if (event.target.id !== "exam-form") return;
  event.preventDefault();
  const fields = new FormData(event.target);
  const config = {
    single: Number(fields.get("single")),
    multiple: Number(fields.get("multiple")),
    minutes: Number(fields.get("minutes"))
  };
  if (config.single + config.multiple === 0) {
    document.getElementById("exam-error").hidden = false;
    return;
  }
  const ids = [
    ...shuffle(singleIds).slice(0, config.single),
    ...shuffle(multipleIds).slice(0, config.multiple)
  ];
  state.exam = {
    ...newSession(ids), config,
    deadline: config.minutes ? Date.now() + config.minutes * 60_000 : null,
    finished: null
  };
  configuringExam = false;
  sheetPage = 0;
  render();
  save();
  showMainTop();
});

document.addEventListener("keydown", event => {
  if (confirmation.open || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
  if (event.target.closest("select, input:not(.choice-input), textarea, summary")) return;
  const letter = event.key.toUpperCase();
  if (/^[A-D]$/.test(letter)) {
    const option = document.querySelector(`.choice-input[value="${letter}"]:not(:disabled)`);
    if (option) {
      event.preventDefault();
      option.click();
      option.focus();
    }
  } else if (event.key === "Enter" && !event.target.closest("button, a")) {
    const command = document.querySelector("#grade-answer:not(:disabled), .feedback ~ .q-actions [data-action='next']:not(:disabled)");
    if (command) {
      event.preventDefault();
      command.click();
    }
  }
});

window.addEventListener("hashchange", () => {
  const route = guideRouteFromHash();
  if (route && state.route !== route) navigate(route);
});

state.route = guideRouteFromHash() ?? state.route;
if (state.route === "wrong" && !state.wrong) enterWrongBook();
sheetPage = Math.floor((activeSession()?.index ?? 0) / sheetSize);
render();
syncClock();
save();
setInterval(syncClock, 500);
