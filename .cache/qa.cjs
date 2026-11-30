const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require(path.join(process.env.QUIZ_NODE_PACKAGES, "playwright"));

const app = pathToFileURL(path.resolve("入党积极分子练习.html")).href;
const namespace = "party-school-quiz-20th/v1";
const issues = [];

function watch(page) {
  page.setDefaultTimeout(6000);
  page.on("pageerror", error => issues.push(error.message));
  page.on("request", request => {
    if (request.url().startsWith("http")) issues.push("Unexpected network request: " + request.url());
  });
}

async function heading(page, title) {
  await page.getByRole("heading", { level: 1, name: title, exact: true }).waitFor();
}

async function nav(page, route) {
  await page.locator('.main-nav [data-route="' + route + '"]').click();
}

async function pick(page, letter) {
  await page.locator(".choice").nth("ABCD".indexOf(letter)).click();
}

async function feedback(page, label) {
  await page.locator("#feedback").getByText(label, { exact: true }).waitFor();
}

async function stateOf(page) {
  return page.evaluate(key => JSON.parse(localStorage.getItem(key)), namespace);
}

async function chooseExamSize(page, single, multiple, minutes) {
  await page.getByLabel("单选题数量").fill(String(single));
  await page.getByLabel("多选题数量").fill(String(multiple));
  await page.getByLabel("考试时长").selectOption(String(minutes));
  await page.getByRole("button", { name: "开始考试", exact: true }).click();
}

async function checkWidth(page, label) {
  const width = await page.evaluate(() => ({
    screen: document.documentElement.clientWidth,
    page: document.documentElement.scrollWidth
  }));
  assert.ok(width.page <= width.screen, JSON.stringify({ label, ...width }));
}

async function runDesktop(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, offline: true });
  let page = await context.newPage();
  watch(page);
  await page.goto(app);
  await heading(page, "顺序练习");
  assert.equal(await page.locator(".q-index").innerText(), "原题第 1 题");
  const questionBank = await page.locator("#question-bank").textContent().then(JSON.parse);
  const answerMap = Object.fromEntries(questionBank.questions.map(q => [q.id, q.key]));
  assert.equal(questionBank.questions.length, 384);
  assert.equal(new Set(questionBank.questions.map(q => q.id)).size, 384);
  assert.equal(await page.locator("#session-progress").getAttribute("max"), "384");
  assert.equal(await page.locator("#grade-answer").isDisabled(), true);
  await checkWidth(page, "桌面练习");
  await page.screenshot({ path: ".cache/desktop.png", fullPage: true });

  await pick(page, "A");
  await page.reload();
  assert.equal(await page.locator('input[value="A"]').isChecked(), true);
  await page.getByRole("button", { name: "确认答案", exact: true }).click();
  await feedback(page, "回答错误");
  assert.equal(await page.locator(".choice-body.is-right .letter").innerText(), "B");
  assert.equal(await page.locator(".choice-body.is-wrong .letter").innerText(), "A");
  assert.equal(await page.locator(".nav-count").innerText(), "1");
  await page.getByRole("button", { name: "下一题 →", exact: true }).click();
  await page.close();
  page = await context.newPage();
  watch(page);
  await page.goto(app);
  assert.equal(await page.locator(".q-index").innerText(), "原题第 2 题");

  await nav(page, "wrong");
  await heading(page, "错题本");
  assert.equal(await page.locator(".q-index").innerText(), "原题第 1 题");
  await pick(page, "B");
  await page.locator("#grade-answer").click();
  await feedback(page, "回答正确");
  assert.equal(await page.locator(".nav-count").isVisible(), false);
  await nav(page, "practice");
  await page.locator('[data-action="scope"][data-value="multiple"]').click();
  assert.equal(await page.locator("#session-progress").getAttribute("max"), "78");
  await pick(page, "A");
  await page.locator("#grade-answer").click();
  await feedback(page, "回答错误");
  await page.getByRole("button", { name: "重新作答", exact: true }).click();
  await page.keyboard.press("A");
  await page.keyboard.press("C");
  await page.keyboard.press("Enter");
  await feedback(page, "回答正确");
  await page.locator('[data-action="order"][data-value="random"]').click();
  await heading(page, "随机练习");
  assert.equal(new Set((await stateOf(page)).practice["multiple/random"].ids).size, 78);
  await page.locator('[data-action="sheet-page"][data-value="1"]').click();
  await page.locator('[data-action="jump"][data-value="30"]').click();
  assert.equal((await stateOf(page)).practice["multiple/random"].index, 30);
  await page.locator('[data-action="order"][data-value="sequence"]').click();
  await feedback(page, "回答正确");
  await page.getByRole("button", { name: "重新开始本组", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "取消", exact: true }).click();
  await feedback(page, "回答正确");

  await nav(page, "reference");
  await heading(page, "参考答案");
  await page.locator("#reference-search").fill("第65题");
  await page.locator("#reference-type").selectOption("multiple");
  assert.equal(await page.locator(".ref-item").count(), 1);
  await page.locator(".ref-item summary").click();
  await page.getByText("D. 诫勉", { exact: false }).waitFor();
  assert.equal(await page.locator(".ref-key").innerText(), "BD");
  assert.equal(await page.locator(".evidence a").count(), 2);
  await page.locator("#reference-search").fill("无效查询xxxx");
  await page.getByText(/未找到题目/).waitFor();

  await nav(page, "review");
  await heading(page, "知识点与答题技巧");
  assert.equal(new URL(page.url()).hash, "#review");
  assert.equal(await page.locator(".guide-section").count(), 7);
  assert.equal(await page.locator("#guide-tips .guide-point").count(), 6);
  await checkWidth(page, "桌面复习提纲");
  await page.screenshot({ path: ".cache/study-guide-desktop.png" });
  await page.locator('[data-action="guide-jump"][data-value="guide-discipline"]').click();
  assert.equal(await page.locator(":focus").textContent(), "党的纪律、处分与纪委");
  await page.locator('#guide-discipline [data-action="guide-example"][data-value="m65"]').click();
  await heading(page, "参考答案");
  assert.equal(new URL(page.url()).hash, "");
  assert.equal(await page.locator(".ref-item[open] .ref-key").innerText(), "BD");
  assert.equal(await page.locator("#reference-type").inputValue(), "multiple");
  await page.getByRole("button", { name: "返回复习提纲", exact: true }).click();
  await heading(page, "知识点与答题技巧");
  assert.equal(await page.locator(":focus").textContent(), "党的纪律、处分与纪委");
  await nav(page, "practice");
  await feedback(page, "回答正确");
  await page.goto(app + "#review");
  await heading(page, "知识点与答题技巧");
  await page.locator('#guide-tips [data-action="guide-example"][data-value="s194"]').click();
  assert.equal(await page.locator(".ref-item[open] .ref-key").innerText(), "B");
  assert.equal(await page.locator("#reference-type").inputValue(), "single");

  await page.goto(app + "#pitfalls");
  await heading(page, "易错点与易混辨析");
  assert.equal(await page.locator(".pitfall-entry").count(), 25);
  assert.equal(await page.locator(".guide-section").count(), 6);
  assert.equal(await page.locator('.main-nav [aria-current="page"]').getAttribute("data-route"), "review");
  await checkWidth(page, "桌面易错辨析");
  await page.screenshot({ path: ".cache/pitfalls-desktop.png" });
  await page.locator('[data-action="guide-jump"][data-value="pitfalls-discipline"]').click();
  assert.equal(await page.locator(":focus").textContent(), "纪律处分与纪委程序");
  await page.locator('#pitfalls-discipline [data-action="guide-example"][data-value="s247"]').click();
  await heading(page, "参考答案");
  assert.match(await page.locator(".ref-item[open] .right-option").textContent(), /备案/);
  await page.getByRole("button", { name: "返回易错辨析" }).click();
  assert.equal(new URL(page.url()).hash, "#pitfalls");
  assert.equal(await page.locator(":focus").textContent(), "纪律处分与纪委程序");
  await page.locator('.study-nav [data-route="review"]').click();
  await heading(page, "知识点与答题技巧");
  await page.locator('.study-nav [data-route="pitfalls"]').click();
  await heading(page, "易错点与易混辨析");

  await nav(page, "exam");
  await heading(page, "模拟考试");
  await chooseExamSize(page, 0, 0, 0);
  await page.getByText("请至少抽取 1 道题。").waitFor();
  await chooseExamSize(page, 2, 2, 0);
  assert.equal(await page.locator("#exam-clock").innerText(), "不限时");
  const { ids } = (await stateOf(page)).exam;
  assert.equal(new Set(ids).size, 4);
  assert.deepEqual(ids.map(id => id[0]), ["s", "s", "m", "m"]);
  await pick(page, answerMap[ids[0]]);
  await page.getByRole("button", { name: "下一题 →", exact: true }).click();
  await pick(page, ["A", "B", "C"].find(letter => letter !== answerMap[ids[1]]));
  await page.getByRole("button", { name: "下一题 →", exact: true }).click();
  await pick(page, answerMap[ids[2]][0]);
  assert.equal(await page.locator("#feedback").count(), 0);
  await page.reload();
  assert.equal(await page.locator("#exam-answered").innerText(), "3 / 4");
  await page.getByRole("button", { name: "下一题 →", exact: true }).click();
  await page.locator(".q-actions").getByRole("button", { name: "交卷", exact: true }).click();
  await page.getByRole("dialog").getByText(/还有 1 道题未作答/).waitFor();
  await page.getByRole("dialog").getByRole("button", { name: "取消", exact: true }).click();
  assert.equal(await page.locator("#feedback").count(), 0);
  await page.locator(".q-actions").getByRole("button", { name: "交卷", exact: true }).click();
  await page.getByRole("button", { name: "交卷并查看成绩", exact: true }).click();
  await heading(page, "考试结果");
  assert.equal(await page.locator(".metric strong").first().innerText(), "25");
  await page.getByText("答对 1 题　答错 2 题　未答 1 题").waitFor();
  await feedback(page, "回答正确");
  await page.locator('[data-action="jump"][data-value="3"]').click();
  await feedback(page, "本题未作答");
  assert.equal(await page.locator(".nav-count").innerText(), "3");

  await page.clock.install();
  await page.getByRole("button", { name: "再考一次", exact: true }).click();
  await chooseExamSize(page, 1, 0, 15);
  assert.match(await page.locator("#exam-clock").innerText(), /^(15:00|14:59)$/);
  await nav(page, "reference");
  await page.clock.fastForward(901_000);
  await nav(page, "exam");
  await heading(page, "考试结果");
  await page.getByText(/时间到，已自动交卷/).waitFor();
  const ended = (await stateOf(page)).exam;
  assert.equal(ended.finished.expired, true);
  await checkWidth(page, "桌面成绩");
  await context.close();
}

async function runMobile(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, offline: true });
  const page = await context.newPage();
  watch(page);
  await page.goto(app);
  await heading(page, "顺序练习");
  await checkWidth(page, "手机练习");
  await page.screenshot({ path: ".cache/phone.png", fullPage: true });
  await nav(page, "exam");
  await checkWidth(page, "手机组卷");
  await chooseExamSize(page, 306, 78, 30);
  assert.equal(new Set((await stateOf(page)).exam.ids).size, 384);
  await checkWidth(page, "手机考试");
  await nav(page, "reference");
  await page.locator("#reference-search").fill("146");
  await page.locator(".ref-item summary").click();
  await checkWidth(page, "手机参考答案");
  await page.setViewportSize({ width: 320, height: 740 });
  await nav(page, "practice");
  await page.locator('[data-action="jump"][data-value="6"]').click();
  await checkWidth(page, "320px 长题");
  await pick(page, "B");
  await page.locator("#grade-answer").click();
  await feedback(page, "回答正确");
  await checkWidth(page, "320px 判题");
  await nav(page, "review");
  await heading(page, "知识点与答题技巧");
  await checkWidth(page, "320px 复习提纲");
  await page.screenshot({ path: ".cache/study-guide-phone.png" });
  await page.locator('.study-nav [data-route="pitfalls"]').click();
  await heading(page, "易错点与易混辨析");
  await checkWidth(page, "320px 易错辨析");
  await page.screenshot({ path: ".cache/pitfalls-phone.png" });
  await context.close();
}

(async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    await runDesktop(browser);
    await runMobile(browser);
    assert.deepEqual(issues, []);
    console.log("Edge offline checks passed: grading, storage, search, pitfalls, study guide, exams, timer, mobile layout.");
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
