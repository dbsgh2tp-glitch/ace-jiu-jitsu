/* 화면과 타이머 계산 로직을 연결합니다. 이 파일에서만 HTML 요소를 조작합니다. */
(function () {
  "use strict";
  const { Timer, validateSettings, totalSeconds, formatTime } = window.AceTimer;
  const $ = (id) => document.getElementById(id);
  const timer = new Timer();
  const panel = $("timer-panel");
  const settingsScreen = $("settings-screen");
  const timerScreen = $("timer-screen");
  const start = $("start-button");
  const form = $("settings-form");
  const fields = $("settings-fields");
  const primary = $("primary-button");
  const reset = $("reset-button");
  const error = $("form-error");
  const presetSelect = $("preset-select");
  const presetName = $("preset-name");
  const presetSave = $("preset-save");
  const presetDelete = $("preset-delete");
  const presetMessage = $("preset-message");
  const storageStatus = $("preset-storage-status");

  const LAST_SETTINGS_KEY = "ace-jiu-jitsu:v0.3:last-settings";
  const USER_PRESETS_KEY = "ace-jiu-jitsu:v0.3:user-presets";
  const MAX_USER_PRESETS = 30;
  const BUILT_IN_PRESETS = Object.freeze([
    { id: "sparring", name: "일반 스파링", settings: { prep: 10, work: 300, rest: 60, rounds: 5 } },
    { id: "competition", name: "대회 대비", settings: { prep: 10, work: 360, rest: 60, rounds: 5 } },
    { id: "drill", name: "기술 드릴", settings: { prep: 10, work: 120, rest: 30, rounds: 5 } },
    { id: "conditioning", name: "체력훈련", settings: { prep: 10, work: 40, rest: 20, rounds: 8 } },
    { id: "tabata", name: "타바타", settings: { prep: 10, work: 20, rest: 10, rounds: 8 } },
  ]);

  let animationId = null;
  let previousSegmentKey = "";
  let userPresets = loadUserPresets();

  function showStorageStatus(message = "") {
    storageStatus.hidden = !message;
    storageStatus.textContent = message;
  }

  function markStorageUnavailable() {
    showStorageStatus("이 브라우저에서는 설정을 저장할 수 없습니다.");
  }

  function readStoredValue(key) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      markStorageUnavailable();
      return null;
    }
  }

  function writeStoredValue(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (err) {
      markStorageUnavailable();
      return false;
    }
  }

  function copySettings(settings) {
    return { prep: settings.prep, work: settings.work, rest: settings.rest, rounds: settings.rounds };
  }

  function validPreset(item) {
    if (!item || typeof item.id !== "string" || !item.id || typeof item.name !== "string") return null;
    const name = item.name.trim();
    if (!name || name.length > 30) return null;
    try {
      return { id: item.id, name, settings: copySettings(validateSettings(item.settings)) };
    } catch (err) {
      return null;
    }
  }

  function loadUserPresets() {
    const stored = readStoredValue(USER_PRESETS_KEY);
    const list = Array.isArray(stored) ? stored : stored?.presets;
    if (!Array.isArray(list)) return [];
    const ids = new Set();
    return list.map(validPreset).filter((preset) => {
      if (!preset || ids.has(preset.id)) return false;
      ids.add(preset.id);
      return true;
    }).slice(0, MAX_USER_PRESETS);
  }

  function loadLastSettings() {
    const stored = readStoredValue(LAST_SETTINGS_KEY);
    const settings = stored?.settings || stored;
    try {
      return settings ? copySettings(validateSettings(settings)) : null;
    } catch (err) {
      return null;
    }
  }

  function saveLastSettings(settings) {
    return writeStoredValue(LAST_SETTINGS_KEY, { version: 1, settings: copySettings(settings) });
  }

  function saveUserPresets() {
    return writeStoredValue(USER_PRESETS_KEY, { version: 1, presets: userPresets });
  }

  function setPresetMessage(message = "") {
    presetMessage.hidden = !message;
    presetMessage.textContent = message;
  }

  function selectedPreset() {
    const value = presetSelect.value;
    if (value.startsWith("builtin:")) {
      const preset = BUILT_IN_PRESETS.find((item) => item.id === value.slice("builtin:".length));
      return preset ? { ...preset, source: "builtin" } : null;
    }
    if (value.startsWith("user:")) {
      const preset = userPresets.find((item) => item.id === value.slice("user:".length));
      return preset ? { ...preset, source: "user" } : null;
    }
    return null;
  }

  function appendPresetOption(value, label) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    presetSelect.appendChild(option);
  }

  function renderPresetControls() {
    const locked = !timerScreen.hidden;
    const preset = selectedPreset();
    presetSelect.disabled = locked;
    presetName.disabled = locked;
    presetSave.disabled = locked;
    presetDelete.disabled = locked || !preset || preset.source !== "user";
    presetSave.textContent = preset?.source === "user" ? "선택 프리셋 수정" : "새 프리셋 등록";
  }

  function renderPresetOptions(selection = presetSelect.value) {
    presetSelect.replaceChildren();
    appendPresetOption("", "프리셋 선택");
    for (const preset of BUILT_IN_PRESETS) appendPresetOption("builtin:" + preset.id, preset.name);
    for (const preset of userPresets) appendPresetOption("user:" + preset.id, "내 프리셋 · " + preset.name);
    const values = new Set(["", ...BUILT_IN_PRESETS.map((preset) => "builtin:" + preset.id), ...userPresets.map((preset) => "user:" + preset.id)]);
    presetSelect.value = values.has(selection) ? selection : "";
    renderPresetControls();
  }

  function writeSettings(settings) {
    const values = [
      ["prep", settings.prep], ["work", settings.work], ["rest", settings.rest],
    ];
    for (const [prefix, seconds] of values) {
      $(prefix + "-min").value = String(Math.floor(seconds / 60));
      $(prefix + "-sec").value = String(seconds % 60);
    }
    $("rounds").value = String(settings.rounds);
  }

  function readSettings() {
    function integer(id, min, max, name) {
      const input = $(id);
      const value = input.valueAsNumber;
      if (!Number.isInteger(value) || value < min || value > max) {
        throw new Error(name + "은(는) " + min + "~" + max + " 사이 정수로 입력하세요.");
      }
      return value;
    }
    function duration(prefix, name) {
      return integer(prefix + "-min", 0, 99, name + " 분") * 60 +
        integer(prefix + "-sec", 0, 59, name + " 초");
    }
    return validateSettings({
      prep: duration("prep", "준비시간"),
      work: duration("work", "운동시간"),
      rest: duration("rest", "휴식시간"),
      rounds: integer("rounds", 1, 99, "라운드"),
    });
  }

  function showError(message = "") {
    error.hidden = !message;
    error.textContent = message;
    start.disabled = Boolean(message);
  }

  function durationLabel(seconds) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds % 3600 / 60);
    const rest = seconds % 60;
    return (hours ? hours + "시간 " : "") + minutes + "분 " + String(rest).padStart(2, "0") + "초";
  }

  function setText(id, value) {
    const el = $(id);
    if (el.textContent !== value) el.textContent = value;
  }

  // 화면 갱신은 언제든 지연될 수 있어, 계산 결과만 화면에 반영합니다.
  function render(state) {
    const phaseNames = { prep: "준비", work: "운동", rest: "휴식", complete: "운동 완료" };
    const statusNames = { ready: "시작 대기", running: "진행 중", paused: "일시정지", completed: "종료" };
    const buttons = { ready: ["▶", "시작"], running: ["Ⅱ", "일시정지"], paused: ["▶", "재개"], completed: ["▶", "다시 시작"] };

    panel.dataset.phase = state.phase;
    panel.dataset.status = state.status;
    panel.dataset.ending = String(state.status === "running" && state.remainingSeconds <= 3 && state.remainingSeconds > 0);
    setText("phase-label", phaseNames[state.phase]);
    setText("run-status", statusNames[state.status]);
    setText("round-display", state.round + " / " + state.totalRounds);
    setText("time-display", formatTime(state.remainingSeconds));
    setText("primary-icon", buttons[state.status][0]);
    setText("primary-text", buttons[state.status][1]);
    const progress = Math.floor(state.progress * 100);
    $("progress-fill").style.width = progress + "%";
    $("phase-progress").setAttribute("aria-valuenow", String(progress));
    setText("progress-text", progress + "%");
    // 타이머 화면에서는 숨겨진 설정폼을 변경하지 못하게 합니다.
    const locked = !timerScreen.hidden;
    fields.disabled = locked;
    $("round-minus").disabled = locked || Number($("rounds").value) <= 1;
    $("round-plus").disabled = locked || Number($("rounds").value) >= 99;
    renderPresetControls();
    renderSegments(state);
  }

  function renderSegments(state) {
    const key = [state.round, state.totalRounds, state.status === "completed", state.phase].join(":");
    if (key === previousSegmentKey) return;
    previousSegmentKey = key;
    const container = $("round-segments");
    // 라운드 수가 많은 경우 개별 막대 대신 숫자로 확인합니다.
    container.parentElement.hidden = state.totalRounds > 20;
    container.replaceChildren();
    if (state.totalRounds > 20) return;
    for (let i = 1; i <= state.totalRounds; i++) {
      const segment = document.createElement("span");
      const done = i < state.round || state.status === "completed" || (i === state.round && state.phase === "rest");
      segment.className = "round-segment" + (done ? " done" : i === state.round ? " current" : "");
      container.appendChild(segment);
    }
  }

  function stopAnimation() {
    if (animationId !== null) cancelAnimationFrame(animationId);
    animationId = null;
  }

  function frame() {
    animationId = null;
    const state = timer.update();
    render(state);
    if (state.status === "running") animationId = requestAnimationFrame(frame);
  }

  function runAnimation() {
    stopAnimation();
    frame();
  }

  function refreshSettings() {
    if (!timerScreen.hidden) return;
    try {
      const settings = readSettings();
      showError();
      setText("total-duration", durationLabel(totalSeconds(settings)));
      saveLastSettings(settings);
      render(timer.reset(settings));
    } catch (err) {
      showError(err.message);
      setText("total-duration", "—");
    }
  }

  // 설정 화면과 타이머 화면은 동시에 표시하지 않습니다.
  function switchScreen(showTimer) {
    settingsScreen.hidden = showTimer;
    timerScreen.hidden = !showTimer;
    fields.disabled = showTimer;
    renderPresetControls();
    window.scrollTo(0, 0);
    $(showTimer ? "phase-label" : "settings-title").focus({ preventScroll: true });
  }

  function startTraining() {
    if (!timerScreen.hidden) return;
    try {
      const settings = readSettings();
      showError();
      timer.start(settings);
      switchScreen(true);
      runAnimation();
    } catch (err) {
      showError(err.message);
    }
  }

  start.addEventListener("click", startTraining);

  primary.addEventListener("click", () => {
    if (timerScreen.hidden) return;
    if (timer.status === "running") {
      stopAnimation();
      render(timer.pause());
    } else if (timer.status === "paused") {
      timer.resume();
      runAnimation();
    } else {
      // 초기화 또는 완료 후에는 기존 설정으로 다시 시작합니다.
      timer.start();
      runAnimation();
    }
  });

  reset.addEventListener("click", () => {
    if (timerScreen.hidden) return;
    stopAnimation();
    // 첫 구간으로 돌아가되 타이머 화면에서 대기합니다.
    render(timer.reset());
  });

  $("back-button").addEventListener("click", () => {
    if (timerScreen.hidden) return;
    timer.update();
    if (timer.status === "running" || timer.status === "paused") {
      if (!window.confirm("훈련을 종료하고 설정 화면으로 돌아갈까요?")) {
        // 확인창을 닫으면 실제 경과시간을 다시 계산합니다.
        if (timer.status === "running") runAnimation();
        return;
      }
    }
    stopAnimation();
    timer.reset();
    switchScreen(false);
    refreshSettings();
  });

  function changeRounds(delta) {
    if (fields.disabled) return;
    const value = $("rounds").valueAsNumber;
    $("rounds").value = String(Math.min(99, Math.max(1, (Number.isInteger(value) ? value : 1) + delta)));
    refreshSettings();
  }

  function presetId() {
    return "preset-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  }

  function presetNameExists(name, exceptId = "") {
    const normalized = name.toLocaleLowerCase();
    return userPresets.some((preset) => preset.id !== exceptId && preset.name.toLocaleLowerCase() === normalized);
  }

  function applySelectedPreset() {
    if (fields.disabled) return;
    const preset = selectedPreset();
    if (!preset) {
      presetName.value = "";
      setPresetMessage();
      renderPresetControls();
      return;
    }
    writeSettings(preset.settings);
    presetName.value = preset.source === "user" ? preset.name : "";
    setPresetMessage("'" + preset.name + "' 설정을 적용했습니다.");
    refreshSettings();
  }

  function savePreset() {
    if (fields.disabled) return;
    let settings;
    try {
      settings = readSettings();
      showError();
    } catch (err) {
      showError(err.message);
      setPresetMessage("올바른 시간과 라운드를 입력한 뒤 저장하세요.");
      return;
    }
    const name = presetName.value.trim();
    if (!name) {
      setPresetMessage("저장할 프리셋 이름을 입력하세요.");
      presetName.focus();
      return;
    }
    const selected = selectedPreset();
    const editing = selected?.source === "user";
    if (presetNameExists(name, editing ? selected.id : "")) {
      setPresetMessage("같은 이름의 내 프리셋이 이미 있습니다.");
      presetName.focus();
      return;
    }
    let saved;
    if (editing) {
      userPresets = userPresets.map((preset) => preset.id === selected.id ? { id: preset.id, name, settings: copySettings(settings) } : preset);
      saved = { id: selected.id, name, settings };
    } else {
      if (userPresets.length >= MAX_USER_PRESETS) {
        setPresetMessage("내 프리셋은 최대 " + MAX_USER_PRESETS + "개까지 저장할 수 있습니다.");
        return;
      }
      saved = { id: presetId(), name, settings: copySettings(settings) };
      userPresets = [...userPresets, saved];
    }
    saveUserPresets();
    saveLastSettings(settings);
    presetName.value = name;
    renderPresetOptions("user:" + saved.id);
    setPresetMessage("'" + name + "' 프리셋을 " + (editing ? "수정했습니다." : "저장했습니다."));
  }

  function deleteSelectedPreset() {
    if (fields.disabled) return;
    const selected = selectedPreset();
    if (!selected || selected.source !== "user") return;
    if (!window.confirm("'" + selected.name + "' 프리셋을 삭제할까요?")) return;
    userPresets = userPresets.filter((preset) => preset.id !== selected.id);
    saveUserPresets();
    presetName.value = "";
    renderPresetOptions("");
    setPresetMessage("'" + selected.name + "' 프리셋을 삭제했습니다.");
  }

  $("round-minus").addEventListener("click", () => changeRounds(-1));
  $("round-plus").addEventListener("click", () => changeRounds(1));
  presetSelect.addEventListener("change", applySelectedPreset);
  presetSave.addEventListener("click", savePreset);
  presetDelete.addEventListener("click", deleteSelectedPreset);
  form.addEventListener("input", refreshSettings);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    startTraining();
  });

  // 탭으로 돌아올 때 현재 시각으로 다시 계산합니다. 잠금 상태의 실행은 보장하지 않습니다.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && timer.status === "running") runAnimation();
  });
  const lastSettings = loadLastSettings();
  if (lastSettings) writeSettings(lastSettings);
  renderPresetOptions();
  refreshSettings();
})();
