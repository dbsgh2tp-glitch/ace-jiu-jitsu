// 실제 브라우저를 대신하는 것이 아니라, 화면 연결 로직을 별도로 확인하는 최소 DOM 모의 테스트입니다.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
const engine = fs.readFileSync(path.join(__dirname, "../js/timer.js"), "utf8");
const app = fs.readFileSync(path.join(__dirname, "../js/app.js"), "utf8");

function setup(initialStorage = {}) {
  let now = 0;
  let animationId = 0;
  let confirmResult = true;
  let confirmations = 0;
  const frames = new Map();
  const storage = new Map(Object.entries(initialStorage));
  function element(id) {
    const tag = html.match(new RegExp('<[^>]+id="' + id + '"[^>]*>'))?.[0] || "";
    return {
      value: tag.match(/value="([^"]*)"/)?.[1] || "",
      get valueAsNumber() { return this.value === "" ? NaN : Number(this.value); },
      textContent: "", hidden: /\bhidden\b/.test(tag), disabled: false, style: {}, dataset: {},
      focus() {},
      parentElement: {}, children: [], attributes: {}, events: {},
      setAttribute(name, value) { this.attributes[name] = value; },
      addEventListener(event, fn) { this.events[event] = fn; },
      replaceChildren() { this.children = []; },
      appendChild(child) { this.children.push(child); },
      click() { if (!this.disabled) this.events.click?.(); },
    };
  }
  const elements = Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(m => [m[1], element(m[1])]));
  const context = vm.createContext({
    document: {
      getElementById: id => elements[id],
      createElement: () => element(""),
      addEventListener() {},
    },
    performance: { now: () => now },
    scrollTo() {},
    confirm: () => { confirmations++; return confirmResult; },
    localStorage: {
      getItem: key => storage.has(key) ? storage.get(key) : null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: key => storage.delete(key),
    },
    requestAnimationFrame: fn => { frames.set(++animationId, fn); return animationId; },
    cancelAnimationFrame: id => frames.delete(id),
  });
  context.window = context;
  vm.runInContext(engine, context);
  vm.runInContext(app, context);
  return {
    el: id => elements[id],
    text: id => elements[id].textContent,
    click: id => elements[id].click(),
    change(id, value) {
      assert.equal(elements["settings-fields"].disabled, false);
      elements[id].value = String(value);
      elements["settings-form"].events.input();
    },
    select(id, value) {
      assert.equal(elements[id].disabled, false);
      elements[id].value = value;
      elements[id].events.change();
    },
    step(ms) {
      now += ms;
      const pending = [...frames.values()];
      frames.clear();
      pending.forEach(fn => fn());
    },
    pending: () => frames.size,
    confirm: result => { confirmResult = result; },
    confirmations: () => confirmations,
    storage: key => storage.get(key),
  };
}

test("초기 설정 및 예상 시간 표시", () => {
  const ui = setup();
  assert.equal(ui.el("settings-screen").hidden, false);
  assert.equal(ui.el("timer-screen").hidden, true);
  assert.equal(ui.text("time-display"), "00:10");
  assert.equal(ui.text("total-duration"), "29분 10초");
  assert.equal(ui.text("round-display"), "1 / 5");
  assert.equal(ui.el("round-segments").children.length, 5);
});

test("시작, 일시정지, 재개, 초기화 버튼과 설정 잠금", () => {
  const ui = setup();
  ui.click("start-button");
  assert.equal(ui.el("settings-screen").hidden, true);
  assert.equal(ui.el("timer-screen").hidden, false);
  assert.equal(ui.text("primary-text"), "일시정지");
  assert.equal(ui.el("settings-fields").disabled, true);
  ui.step(3000);
  assert.equal(ui.text("time-display"), "00:07");
  ui.click("primary-button");
  assert.equal(ui.text("primary-text"), "재개");
  assert.equal(ui.pending(), 0);
  ui.step(30000);
  assert.equal(ui.text("time-display"), "00:07");
  ui.click("primary-button");
  ui.step(1000);
  assert.equal(ui.text("time-display"), "00:06");
  ui.click("reset-button");
  assert.equal(ui.text("primary-text"), "시작");
  assert.equal(ui.text("time-display"), "00:10");
  assert.equal(ui.el("settings-fields").disabled, true);
  assert.equal(ui.el("timer-screen").hidden, false);
  assert.equal(ui.pending(), 0);
  ui.click("primary-button");
  ui.step(1000);
  assert.equal(ui.text("time-display"), "00:09");
});

test("설정 변경, 구간 색상 및 라운드 표시, 마지막 라운드 종료", () => {
  const ui = setup();
  for (const [id, value] of [["prep-sec", 1], ["work-min", 0], ["work-sec", 4], ["rest-min", 0], ["rest-sec", 1], ["rounds", 2]]) ui.change(id, value);
  assert.equal(ui.text("total-duration"), "0분 10초");
  ui.click("start-button");
  assert.equal(ui.el("timer-panel").dataset.phase, "prep");
  assert.equal(ui.el("timer-panel").dataset.ending, "true");
  ui.step(1000);
  assert.equal(ui.el("timer-panel").dataset.phase, "work");
  assert.equal(ui.el("timer-panel").dataset.ending, "false");
  ui.step(4000);
  assert.equal(ui.el("timer-panel").dataset.phase, "rest");
  ui.step(1000);
  assert.equal(ui.text("round-display"), "2 / 2");
  ui.step(4000);
  assert.equal(ui.text("phase-label"), "운동 완료");
  assert.equal(ui.text("time-display"), "00:00");
  assert.equal(ui.text("primary-text"), "다시 시작");
  assert.equal(ui.pending(), 0);
  ui.click("primary-button");
  assert.equal(ui.text("round-display"), "1 / 2");
});

test("잘못된 초와 라운드, 0초 운동은 시작 방지", () => {
  const ui = setup();
  ui.change("prep-sec", 60);
  assert.equal(ui.el("form-error").hidden, false);
  assert.equal(ui.el("start-button").disabled, true);
  ui.change("prep-sec", 0);
  assert.equal(ui.el("start-button").disabled, false);
  ui.change("work-min", 0);
  assert.equal(ui.el("start-button").disabled, true);
  ui.change("work-sec", 1);
  ui.change("rounds", 0);
  assert.equal(ui.el("start-button").disabled, true);
  ui.change("rounds", 1);
  assert.equal(ui.el("start-button").disabled, false);
});

test("라운드 +/-와 1~99 경계", () => {
  const ui = setup();
  ui.click("round-plus");
  assert.equal(ui.text("round-display"), "1 / 6");
  ui.click("round-minus");
  assert.equal(ui.text("round-display"), "1 / 5");
  ui.change("rounds", 1);
  assert.equal(ui.el("round-minus").disabled, true);
  ui.change("rounds", 99);
  assert.equal(ui.el("round-plus").disabled, true);
  assert.equal(ui.el("round-segments").parentElement.hidden, true);
});

test("완료 화면에서 설정으로 돌아가면 이전 설정 유지", () => {
  const ui = setup();
  for (const [id, value] of [["prep-sec", 0], ["work-min", 0], ["work-sec", 1], ["rounds", 1]]) ui.change(id, value);
  ui.click("start-button");
  ui.step(1000);
  assert.equal(ui.text("primary-text"), "다시 시작");
  assert.equal(ui.el("timer-screen").hidden, false);
  ui.click("back-button");
  assert.equal(ui.el("settings-screen").hidden, false);
  assert.equal(ui.el("timer-screen").hidden, true);
  assert.equal(ui.el("settings-fields").disabled, false);
  assert.equal(ui.el("work-sec").value, "1");
  assert.equal(ui.confirmations(), 0);
  ui.click("start-button");
  assert.equal(ui.text("time-display"), "00:01");
});

test("운동 도중 설정 이동 취소 시 타이머 계속 진행", () => {
  const ui = setup();
  ui.click("start-button");
  ui.step(3000);
  ui.confirm(false);
  ui.click("back-button");
  assert.equal(ui.confirmations(), 1);
  assert.equal(ui.el("timer-screen").hidden, false);
  assert.equal(ui.pending(), 1);
  ui.step(1000);
  assert.equal(ui.text("time-display"), "00:06");
});

test("운동 도중 설정 이동 확인 시 타이머 정지, 설정 유지", () => {
  const ui = setup();
  ui.change("rounds", 3);
  ui.click("start-button");
  ui.step(3000);
  ui.click("back-button");
  assert.equal(ui.confirmations(), 1);
  assert.equal(ui.el("timer-screen").hidden, true);
  assert.equal(ui.el("settings-screen").hidden, false);
  assert.equal(ui.pending(), 0);
  assert.equal(ui.el("rounds").value, "3");
  ui.change("prep-sec", 4);
  ui.click("start-button");
  assert.equal(ui.text("round-display"), "1 / 3");
  assert.equal(ui.text("time-display"), "00:04");
});

test("일시정지 후 설정 이동을 취소해도 남은 시간 고정", () => {
  const ui = setup();
  ui.click("start-button");
  ui.step(3000);
  ui.click("primary-button");
  ui.confirm(false);
  ui.click("back-button");
  ui.step(10000);
  assert.equal(ui.text("time-display"), "00:07");
  assert.equal(ui.text("primary-text"), "재개");
  assert.equal(ui.pending(), 0);
});

test("잘못된 입력은 화면 전환 없이 오류 유지", () => {
  const ui = setup();
  ui.change("prep-sec", 60);
  ui.click("start-button");
  assert.equal(ui.el("settings-screen").hidden, false);
  assert.equal(ui.el("timer-screen").hidden, true);
  assert.equal(ui.el("form-error").hidden, false);
  assert.equal(ui.pending(), 0);
});

test("훈련 중 시작 버튼 연타로 애니메이션이 중복되지 않음", () => {
  const ui = setup();
  ui.click("start-button");
  ui.click("start-button");
  assert.equal(ui.pending(), 1);
  ui.step(1000);
  assert.equal(ui.text("time-display"), "00:09");
});

test("기본 프리셋 적용과 내 프리셋 저장, 수정, 삭제", () => {
  const ui = setup();
  ui.select("preset-select", "builtin:tabata");
  assert.equal(ui.el("prep-sec").value, "10");
  assert.equal(ui.el("work-sec").value, "20");
  assert.equal(ui.el("rest-sec").value, "10");
  assert.equal(ui.el("rounds").value, "8");
  assert.deepEqual(JSON.parse(ui.storage("ace-jiu-jitsu:v0.3:last-settings")).settings, { prep: 10, work: 20, rest: 10, rounds: 8 });

  ui.el("preset-name").value = "테스트 훈련";
  ui.click("preset-save");
  let presets = JSON.parse(ui.storage("ace-jiu-jitsu:v0.3:user-presets")).presets;
  assert.equal(presets.length, 1);
  assert.equal(presets[0].name, "테스트 훈련");
  assert.equal(ui.el("preset-delete").disabled, false);

  ui.change("work-sec", 25);
  ui.click("preset-save");
  presets = JSON.parse(ui.storage("ace-jiu-jitsu:v0.3:user-presets")).presets;
  assert.equal(presets.length, 1);
  assert.equal(presets[0].settings.work, 25);

  ui.click("preset-delete");
  presets = JSON.parse(ui.storage("ace-jiu-jitsu:v0.3:user-presets")).presets;
  assert.equal(presets.length, 0);
  assert.equal(ui.el("preset-select").value, "");
});

test("저장한 마지막 설정을 다음 실행에서 복원", () => {
  const saved = JSON.stringify({ version: 1, settings: { prep: 3, work: 125, rest: 15, rounds: 4 } });
  const ui = setup({ "ace-jiu-jitsu:v0.3:last-settings": saved });
  assert.equal(ui.el("prep-sec").value, "3");
  assert.equal(ui.el("work-min").value, "2");
  assert.equal(ui.el("work-sec").value, "5");
  assert.equal(ui.el("rest-sec").value, "15");
  assert.equal(ui.el("rounds").value, "4");
});
