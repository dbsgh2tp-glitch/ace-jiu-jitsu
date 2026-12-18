/* 타이머 계산만 담당합니다. HTML에 의존하지 않아 브라우저와 Node.js에서 모두 테스트할 수 있습니다. */
(function (root) {
  "use strict";

  const DEFAULT_SETTINGS = Object.freeze({ prep: 10, work: 300, rest: 60, rounds: 5 });
  const MAX_SECONDS = 99 * 60 + 59;

  function validateSettings(settings) {
    if (!settings || typeof settings !== "object") throw new Error("시간 설정을 확인하세요.");
    for (const key of ["prep", "work", "rest"]) {
      const min = key === "work" ? 1 : 0;
      if (!Number.isInteger(settings[key]) || settings[key] < min || settings[key] > MAX_SECONDS) {
        throw new Error(key === "work" ? "운동시간은 1초 이상, 99분 59초 이하여야 합니다." : "준비·휴식시간은 0초 이상, 99분 59초 이하여야 합니다.");
      }
    }
    if (!Number.isInteger(settings.rounds) || settings.rounds < 1 || settings.rounds > 99) {
      throw new Error("라운드는 1~99회로 설정하세요.");
    }
    return { prep: settings.prep, work: settings.work, rest: settings.rest, rounds: settings.rounds };
  }

  function totalSeconds(settings) {
    const s = validateSettings(settings);
    return s.prep + s.work * s.rounds + s.rest * (s.rounds - 1);
  }

  // 준비는 처음 한 번만 진행하고, 마지막 운동 뒤에는 휴식을 추가하지 않습니다.
  function buildPhases(settings) {
    const s = validateSettings(settings);
    const phases = [];
    if (s.prep > 0) phases.push({ kind: "prep", round: 1, durationMs: s.prep * 1000 });
    for (let round = 1; round <= s.rounds; round++) {
      phases.push({ kind: "work", round, durationMs: s.work * 1000 });
      if (round < s.rounds && s.rest > 0) {
        phases.push({ kind: "rest", round, durationMs: s.rest * 1000 });
      }
    }
    return phases;
  }

  class Timer {
    // 테스트 시 가짜 시계를 주입할 수 있습니다. 실제 실행은 단조 증가 시계 performance.now() 사용.
    constructor(settings = DEFAULT_SETTINGS, clock = () => performance.now()) {
      this.clock = clock;
      this.reset(settings);
    }

    reset(settings = this.settings) {
      this.settings = validateSettings(settings);
      this.phases = buildPhases(this.settings);
      this.index = 0;
      this.status = "ready";
      this.deadline = null;
      this.remainingMs = this.phases[0].durationMs;
      return this.snapshot();
    }

    start(settings = this.settings) {
      if (this.status === "running" || this.status === "paused") return this.snapshot();
      this.reset(settings);
      this.deadline = this.clock() + this.remainingMs;
      this.status = "running";
      return this.snapshot();
    }

    // 1초씩 빼지 않고 각 구간의 실제 종료 시각과 현재 시각의 차이를 계산합니다.
    // 화면 갱신이 늦어져도 다음 구간 종료 시각은 이전 종료 시각에 이어서 계산합니다.
    update(now = this.clock()) {
      if (this.status !== "running") return this.snapshot();
      while (now >= this.deadline) {
        this.index += 1;
        if (this.index >= this.phases.length) {
          this.index = this.phases.length - 1;
          this.status = "completed";
          this.remainingMs = 0;
          this.deadline = null;
          return this.snapshot();
        }
        this.deadline += this.phases[this.index].durationMs;
      }
      this.remainingMs = Math.max(0, this.deadline - now);
      return this.snapshot();
    }

    pause() {
      // 누르기 직전에 구간이 끝났을 가능성까지 반영합니다.
      if (this.status === "running") {
        this.update();
        if (this.status === "running") {
          this.status = "paused";
          this.deadline = null;
        }
      }
      return this.snapshot();
    }

    resume() {
      if (this.status === "paused") {
        this.deadline = this.clock() + this.remainingMs;
        this.status = "running";
      }
      return this.snapshot();
    }

    snapshot() {
      const phase = this.phases[this.index];
      const completed = this.status === "completed";
      return {
        status: this.status,
        phase: completed ? "complete" : phase.kind,
        round: completed ? this.settings.rounds : phase.round,
        totalRounds: this.settings.rounds,
        remainingMs: this.remainingMs,
        remainingSeconds: Math.ceil(this.remainingMs / 1000),
        progress: completed ? 1 : Math.max(0, Math.min(1, 1 - this.remainingMs / phase.durationMs)),
      };
    }
  }

  function formatTime(seconds) {
    return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
  }

  const api = { Timer, DEFAULT_SETTINGS, validateSettings, totalSeconds, buildPhases, formatTime };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.AceTimer = api;
})(globalThis);
