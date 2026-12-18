// Node.js 기본 테스트 도구만 사용합니다. npm 설치는 필요하지 않습니다.
const test = require("node:test");
const assert = require("node:assert/strict");
const { Timer, DEFAULT_SETTINGS, validateSettings, totalSeconds, buildPhases, formatTime } = require("../js/timer.js");

const short = { prep: 2, work: 3, rest: 1, rounds: 2 };
function fixture(settings = short) {
  let now = 0;
  const timer = new Timer(settings, () => now);
  return {
    timer,
    wait(ms) { now += ms; return timer.update(); },
    jump(ms) { now += ms; },
  };
}

test("기본 설정은 총 29분 10초", () => {
  assert.equal(totalSeconds(DEFAULT_SETTINGS), 1750);
});

test("준비 → 운동 1 → 휴식 → 운동 2; 마지막 휴식 없음", () => {
  assert.deepEqual(buildPhases(short).map(p => [p.kind, p.round]), [
    ["prep", 1], ["work", 1], ["rest", 1], ["work", 2],
  ]);
  const { timer, wait } = fixture();
  assert.equal(timer.start().phase, "prep");
  assert.equal(wait(2000).phase, "work");
  assert.equal(wait(3000).phase, "rest");
  const next = wait(1000);
  assert.equal(next.phase, "work");
  assert.equal(next.round, 2);
  assert.equal(wait(3000).status, "completed");
  assert.equal(timer.snapshot().remainingSeconds, 0);
});

test("지연에도 실제 경과시간을 적용하고 여러 구간을 건너뛸 수 있음", () => {
  const { timer, wait } = fixture();
  timer.start();
  const late = wait(7200);
  assert.equal(late.round, 2);
  assert.equal(late.phase, "work");
  assert.equal(late.remainingMs, 1800);
  assert.equal(late.remainingSeconds, 2);
  assert.equal(wait(1800).status, "completed");
});

test("일시정지 중 시간이 흐르지 않고 재개 시 밀리초까지 유지", () => {
  const { timer, wait } = fixture();
  timer.start();
  wait(750);
  assert.equal(timer.pause().remainingMs, 1250);
  assert.equal(wait(50000).remainingMs, 1250);
  assert.equal(timer.resume().status, "running");
  assert.equal(wait(1249).remainingMs, 1);
  assert.equal(wait(1).phase, "work");
});

test("정확한 구간 경계에 일시정지하면 다음 구간에서 정지", () => {
  const { timer, jump } = fixture();
  timer.start();
  jump(2000);
  const state = timer.pause();
  assert.equal(state.status, "paused");
  assert.equal(state.phase, "work");
  assert.equal(state.remainingMs, 3000);
});

test("정확한 최종 종료 시점에 일시정지 버튼을 눌러도 완료", () => {
  const { timer, jump } = fixture();
  timer.start();
  jump(9000);
  assert.equal(timer.pause().status, "completed");
});

test("초기화는 설정을 유지하고 첫 구간으로 돌아감", () => {
  const { timer, wait } = fixture();
  timer.start();
  wait(3100);
  const state = timer.reset();
  assert.equal(state.status, "ready");
  assert.equal(state.phase, "prep");
  assert.equal(state.remainingSeconds, 2);
  assert.equal(state.round, 1);
  assert.equal(wait(10000).remainingSeconds, 2);
});

test("준비와 휴식이 0초이면 연속 운동", () => {
  const { timer, wait } = fixture({ prep: 0, work: 1, rest: 0, rounds: 2 });
  assert.equal(timer.start().phase, "work");
  assert.equal(wait(1000).round, 2);
  assert.equal(wait(1000).status, "completed");
});

test("한 라운드는 휴식 포함 안 함", () => {
  const settings = { prep: 0, work: 1, rest: 60, rounds: 1 };
  const { timer, wait } = fixture(settings);
  assert.equal(totalSeconds(settings), 1);
  timer.start();
  assert.equal(wait(1000).status, "completed");
});

test("종료 뒤 다시 시작 가능", () => {
  const { timer, wait } = fixture();
  timer.start();
  wait(9000);
  assert.equal(timer.start().round, 1);
  assert.equal(timer.snapshot().remainingSeconds, 2);
});

test("실행 중 중복 시작과 재개는 타이머를 재설정하지 않음", () => {
  const { timer, wait } = fixture();
  timer.start();
  wait(1000);
  timer.start();
  timer.resume();
  assert.equal(wait(1000).phase, "work");
});

test("잘못된 설정은 거부", () => {
  for (const overrides of [{ work: 0 }, { prep: -1 }, { rest: 1.5 }, { work: 6000 }, { rounds: 0 }, { rounds: 100 }, { rounds: NaN }, { prep: "10" }]) {
    assert.throws(() => validateSettings({ ...short, ...overrides }));
  }
  assert.doesNotThrow(() => validateSettings({ prep: 5999, work: 5999, rest: 5999, rounds: 99 }));
});

test("분:초 표시, 최대 99분 59초", () => {
  assert.equal(formatTime(0), "00:00");
  assert.equal(formatTime(9), "00:09");
  assert.equal(formatTime(65), "01:05");
  assert.equal(formatTime(5999), "99:59");
});

test("불규칙한 갱신이 99라운드에 누적 오차를 만들지 않음", () => {
  const settings = { prep: 10, work: 40, rest: 20, rounds: 99 };
  const { timer, wait } = fixture(settings);
  timer.start();
  let elapsed = 0;
  const finalMs = totalSeconds(settings) * 1000;
  while (elapsed < finalMs - 1) {
    const interval = Math.min(13784, finalMs - 1 - elapsed);
    elapsed += interval;
    assert.equal(wait(interval).status, "running");
  }
  assert.equal(wait(1).status, "completed");
});

test("일시정지 상태에서 초기화 혹은 재개 연타에 안전", () => {
  const { timer, wait } = fixture();
  timer.start();
  wait(500);
  timer.pause();
  timer.pause();
  assert.equal(timer.reset().status, "ready");
  assert.equal(timer.resume().status, "ready");
});
