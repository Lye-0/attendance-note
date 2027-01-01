(() => {
  "use strict";

  const STORAGE_KEY = "attendance-note-v1";
  const APP_VERSION = 1;
  const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];
  const QUICK_BREAKS = [0, 30, 45];
  const DEFAULT_SETTINGS = {
    payMode: "hourly",
    hourlyWage: 0,
    dailyWage: 0,
    dailyTransport: 0,
    monthlyTransport: 0,
  };

  let state;
  let selectedDate;
  let toastTimer;
  let els = {};

  function pad(value) {
    return String(value).padStart(2, "0");
  }

  function getMonthKey(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
  }

  function isMonthKey(value) {
    return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
  }

  function getMonthParts(monthKey) {
    const [year, month] = monthKey.split("-").map(Number);
    return { year, month };
  }

  function getDaysInMonth(monthKey) {
    const { year, month } = getMonthParts(monthKey);
    return new Date(year, month, 0).getDate();
  }

  function getDateKey(monthKey, day) {
    return `${monthKey}-${pad(day)}`;
  }

  function getDateFromKey(dateKey) {
    const [year, month, day] = dateKey.split("-").map(Number);
    return new Date(year, month - 1, day);
  }

  function getInitialSelectedDate(monthKey) {
    const today = new Date();
    if (getMonthKey(today) === monthKey) return getDateKey(monthKey, today.getDate());
    return getDateKey(monthKey, 1);
  }

  function isDateKeyForMonth(dateKey, monthKey) {
    if (typeof dateKey !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;
    return dateKey.slice(0, 7) === monthKey && Number(dateKey.slice(8)) >= 1 && Number(dateKey.slice(8)) <= getDaysInMonth(monthKey);
  }

  function numberOrZero(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? Math.round(number) : 0;
  }

  function normalizeName(value) {
    return typeof value === "string" ? value.trim().slice(0, 80) : "";
  }

  function clampBreak(value) {
    return Math.min(1440, Math.max(0, numberOrZero(value)));
  }

  function normalizeSettings(input) {
    const source = input && typeof input === "object" ? input : {};
    return {
      payMode: source.payMode === "daily" ? "daily" : "hourly",
      hourlyWage: numberOrZero(source.hourlyWage),
      dailyWage: numberOrZero(source.dailyWage),
      dailyTransport: numberOrZero(source.dailyTransport),
      monthlyTransport: numberOrZero(source.monthlyTransport),
    };
  }

  function normalizeTime(value) {
    return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : "";
  }

  function normalizeEntry(input) {
    const source = input && typeof input === "object" ? input : {};
    return {
      start: normalizeTime(source.start),
      end: normalizeTime(source.end),
      breakMinutes: clampBreak(source.breakMinutes),
      transport: source.transport === true,
    };
  }

  function createDefaultState() {
    return {
      version: APP_VERSION,
      currentMonth: getMonthKey(new Date()),
      profile: { name: "" },
      settings: { ...DEFAULT_SETTINGS },
      months: {},
    };
  }

  function normalizeState(input) {
    const base = createDefaultState();
    const source = input && typeof input === "object" ? input : {};
    const currentMonth = isMonthKey(source.currentMonth) ? source.currentMonth : base.currentMonth;
    const normalized = {
      version: APP_VERSION,
      currentMonth,
      profile: { name: normalizeName(source.profile?.name) },
      settings: normalizeSettings(source.settings),
      months: {},
    };

    if (source.months && typeof source.months === "object" && !Array.isArray(source.months)) {
      Object.entries(source.months).forEach(([monthKey, monthSource]) => {
        if (!isMonthKey(monthKey) || !monthSource || typeof monthSource !== "object") return;
        const record = {
          settings: normalizeSettings(monthSource.settings || normalized.settings),
          entries: {},
        };
        if (monthSource.entries && typeof monthSource.entries === "object" && !Array.isArray(monthSource.entries)) {
          Object.entries(monthSource.entries).forEach(([dateKey, entrySource]) => {
            if (isDateKeyForMonth(dateKey, monthKey)) {
              const entry = normalizeEntry(entrySource);
              if (!isEmptyEntry(entry)) record.entries[dateKey] = entry;
            }
          });
        }
        normalized.months[monthKey] = record;
      });
    }

    return normalized;
  }

  function loadState() {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      return stored ? normalizeState(JSON.parse(stored)) : createDefaultState();
    } catch (error) {
      return createDefaultState();
    }
  }

  function saveState() {
    try {
      state.version = APP_VERSION;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      setSaveStatus("保存済み");
    } catch (error) {
      setSaveStatus("保存できません", "error");
    }
  }

  function setSaveStatus(label, mode = "saved") {
    if (!els.saveStatus) return;
    els.saveStatus.classList.toggle("is-saving", mode === "saving");
    els.saveStatus.classList.toggle("is-error", mode === "error");
    const dot = els.saveStatus.querySelector(".save-dot");
    if (dot) dot.setAttribute("aria-label", label);
    const labelNode = els.saveStatus.querySelector(".save-label");
    if (labelNode) labelNode.textContent = label;
  }

  function getMonthRecord(monthKey = state.currentMonth) {
    if (!state.months[monthKey]) {
      state.months[monthKey] = {
        settings: { ...state.settings },
        entries: {},
      };
    }
    const record = state.months[monthKey];
    if (!record.entries || typeof record.entries !== "object") record.entries = {};
    if (!record.settings || typeof record.settings !== "object") record.settings = { ...state.settings };
    return record;
  }

  function getMonthSettings(monthKey = state.currentMonth) {
    return normalizeSettings(getMonthRecord(monthKey).settings);
  }

  function getEntry(dateKey, monthKey = state.currentMonth) {
    const entry = getMonthRecord(monthKey).entries[dateKey];
    return entry ? normalizeEntry(entry) : { start: "", end: "", breakMinutes: 0, transport: false };
  }

  function isEmptyEntry(entry) {
    return !entry.start && !entry.end && entry.breakMinutes === 0 && entry.transport !== true;
  }

  function updateEntry(dateKey, field, value, monthKey = state.currentMonth) {
    const record = getMonthRecord(monthKey);
    const hadStoredEntry = Boolean(record.entries[dateKey]);
    const entry = getEntry(dateKey, monthKey);
    if (field === "start" || field === "end") {
      entry[field] = normalizeTime(value);
      if (field === "start" && entry.start && !hadStoredEntry) entry.transport = true;
    } else if (field === "breakMinutes") {
      entry.breakMinutes = clampBreak(value);
    } else if (field === "transport") {
      entry.transport = Boolean(value);
    }

    if (isEmptyEntry(entry)) {
      delete record.entries[dateKey];
    } else {
      record.entries[dateKey] = entry;
    }
    return entry;
  }

  function timeToMinutes(value) {
    if (!normalizeTime(value)) return null;
    const [hours, minutes] = value.split(":").map(Number);
    return hours * 60 + minutes;
  }

  function calculateEntry(entry) {
    const start = timeToMinutes(entry.start);
    const end = timeToMinutes(entry.end);
    if (start === null || end === null) return null;

    let endMinutes = end;
    if (endMinutes < start) endMinutes += 1440;
    const grossMinutes = endMinutes - start;
    const breakMinutes = clampBreak(entry.breakMinutes);
    return {
      grossMinutes,
      breakMinutes,
      actualMinutes: Math.max(0, grossMinutes - breakMinutes),
      breakTooLong: breakMinutes > grossMinutes,
    };
  }

  function calculateMonth(monthKey = state.currentMonth) {
    const record = getMonthRecord(monthKey);
    const settings = getMonthSettings(monthKey);
    let workdays = 0;
    let totalMinutes = 0;
    let transportDays = 0;

    for (let day = 1; day <= getDaysInMonth(monthKey); day += 1) {
      const dateKey = getDateKey(monthKey, day);
      const entry = getEntry(dateKey, monthKey);
      const result = calculateEntry(entry);
      if (!result) continue;
      workdays += 1;
      totalMinutes += result.actualMinutes;
      if (entry.transport === true) transportDays += 1;
    }

    const salary = settings.payMode === "daily"
      ? workdays * settings.dailyWage
      : (totalMinutes / 60) * settings.hourlyWage;
    const dailyTransportTotal = transportDays * settings.dailyTransport;
    const monthlyTransportTotal = workdays > 0 ? settings.monthlyTransport : 0;
    const transport = dailyTransportTotal + monthlyTransportTotal;

    return {
      settings,
      workdays,
      totalMinutes,
      transportDays,
      dailyTransportTotal,
      monthlyTransportTotal,
      salary,
      transport,
      total: salary + transport,
      record,
    };
  }

  function formatCurrency(value) {
    return `¥${Math.round(value || 0).toLocaleString("ja-JP")}`;
  }

  function formatDuration(minutes, compact = false) {
    if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return "—";
    const safeMinutes = Math.max(0, Math.round(minutes));
    const hours = Math.floor(safeMinutes / 60);
    const rest = safeMinutes % 60;
    return compact ? `${hours}h ${pad(rest)}m` : `${hours}時間${pad(rest)}分`;
  }

  function formatMonthTitle(monthKey) {
    const { year, month } = getMonthParts(monthKey);
    return `${year}年${month}月`;
  }

  function formatDateLabel(dateKey) {
    const date = getDateFromKey(dateKey);
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  }

  function formatOutputDate() {
    const now = new Date();
    return `${now.getFullYear()}/${pad(now.getMonth() + 1)}/${pad(now.getDate())}`;
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function entryCardTemplate(dateKey) {
    const date = getDateFromKey(dateKey);
    const entry = getEntry(dateKey);
    const result = calculateEntry(entry);
    const isQuickBreak = QUICK_BREAKS.includes(entry.breakMinutes);
    const actualText = result ? formatDuration(result.actualMinutes) : "—";
    let message = "";
    if (result && result.breakTooLong) {
      message = "休憩が勤務時間を超えています";
    } else if (entry.start && !entry.end) {
      message = "退勤を入力すると計算します";
    } else if (!entry.start && entry.end) {
      message = "出勤を入力してください";
    }

    return `
      <article class="attendance-card${result ? " is-complete" : ""}" data-date="${dateKey}">
        <div class="day-cell">
          <span class="day-number">${date.getDate()}</span>
          <div>
            <strong>${escapeHtml(formatDateLabel(dateKey))}</strong>
            <span>${WEEKDAYS[date.getDay()]}曜日</span>
          </div>
        </div>
        <div class="time-control">
          <label for="start-${dateKey}">出勤時刻</label>
          <div class="input-with-button">
            <input class="time-input" id="start-${dateKey}" data-field="start" data-date="${dateKey}" type="time" value="${escapeHtml(entry.start)}" autocomplete="off" aria-label="${escapeHtml(formatDateLabel(dateKey))}の出勤時刻" />
            <button class="now-button" type="button" data-action="now" data-target="start" data-date="${dateKey}">今</button>
          </div>
        </div>
        <div class="time-control">
          <label for="end-${dateKey}">退勤時刻</label>
          <div class="input-with-button">
            <input class="time-input" id="end-${dateKey}" data-field="end" data-date="${dateKey}" type="time" value="${escapeHtml(entry.end)}" autocomplete="off" aria-label="${escapeHtml(formatDateLabel(dateKey))}の退勤時刻" />
            <button class="now-button" type="button" data-action="now" data-target="end" data-date="${dateKey}">今</button>
          </div>
        </div>
        <div class="break-control">
          <label>休憩時間</label>
          <div class="break-options" role="group" aria-label="${escapeHtml(formatDateLabel(dateKey))}の休憩時間">
            ${QUICK_BREAKS.map((minutes) => `<button class="break-chip${entry.breakMinutes === minutes ? " is-active" : ""}" type="button" data-action="set-break" data-minutes="${minutes}" data-date="${dateKey}" aria-pressed="${entry.breakMinutes === minutes}">${minutes}分</button>`).join("")}
            <label class="custom-break" for="break-${dateKey}">
              <span>任意</span>
              <input class="number-input" id="break-${dateKey}" data-field="breakMinutes" data-date="${dateKey}" type="number" min="0" max="1440" step="5" inputmode="numeric" value="${isQuickBreak || entry.breakMinutes === 0 ? "" : entry.breakMinutes}" placeholder="分" aria-label="任意の休憩時間（分）" />
              <span>分</span>
            </label>
          </div>
        </div>
        <div class="entry-actions">
          <button class="now-button" type="button" data-action="delete-entry" data-date="${dateKey}" aria-label="${escapeHtml(formatDateLabel(dateKey))}の入力を削除">この日の入力を削除</button>
        </div>
        <div class="day-result">
          <div>
            <span class="actual-time">実働 <strong>${actualText}</strong></span>
            <span class="entry-message">${escapeHtml(message)}</span>
          </div>
          <label class="transport-toggle">
            <input type="checkbox" data-field="transport" data-date="${dateKey}"${entry.transport === true ? " checked" : ""} aria-label="${escapeHtml(formatDateLabel(dateKey))}の交通費あり" />
            <span class="transport-switch" aria-hidden="true"></span>
            <span class="transport-copy">交通費あり</span>
          </label>
        </div>
      </article>
    `;
  }

  function calendarDayTemplate(dateKey) {
    const date = getDateFromKey(dateKey);
    const entry = getEntry(dateKey);
    const result = calculateEntry(entry);
    const today = new Date();
    const isToday = getMonthKey(today) === state.currentMonth && today.getDate() === date.getDate();
    const isSelected = dateKey === selectedDate;
    const hasPartialInput = Boolean(entry.start || entry.end);
    const status = result ? formatDuration(result.actualMinutes, true) : (hasPartialInput ? "入力中" : "");
    const statusClass = result ? "is-complete" : (hasPartialInput ? "is-partial" : "is-empty");
    const label = `${formatDateLabel(dateKey)}（${WEEKDAYS[date.getDay()]}曜日）${result ? `、実働${formatDuration(result.actualMinutes)}` : hasPartialInput ? "、入力途中" : "、未入力"}`;
    return `
      <button class="calendar-day${isSelected ? " is-selected" : ""}${isToday ? " is-today" : ""}${date.getDay() === 0 ? " is-sunday" : ""}${date.getDay() === 6 ? " is-saturday" : ""}" type="button" role="gridcell" aria-selected="${isSelected}" aria-label="${escapeHtml(label)}" data-calendar-date="${dateKey}">
        <span class="calendar-day-number">${date.getDate()}</span>
        <span class="calendar-day-status ${statusClass}"><span class="calendar-status-dot" aria-hidden="true"></span>${escapeHtml(status)}</span>
        ${result && entry.transport === true ? '<span class="calendar-transport" aria-label="交通費あり">交</span>' : ""}
      </button>
    `;
  }

  function renderCalendar() {
    const firstDate = getDateFromKey(getDateKey(state.currentMonth, 1));
    const leadingBlanks = firstDate.getDay();
    const cells = [];
    for (let index = 0; index < leadingBlanks; index += 1) {
      cells.push('<span class="calendar-blank" aria-hidden="true"></span>');
    }
    for (let day = 1; day <= getDaysInMonth(state.currentMonth); day += 1) {
      cells.push(calendarDayTemplate(getDateKey(state.currentMonth, day)));
    }
    els.calendarGrid.innerHTML = cells.join("");
  }

  function renderEntries() {
    if (!selectedDate || !isDateKeyForMonth(selectedDate, state.currentMonth)) selectedDate = getInitialSelectedDate(state.currentMonth);
    const date = getDateFromKey(selectedDate);
    const result = calculateEntry(getEntry(selectedDate));
    els.selectedDayHeading.textContent = `${formatDateLabel(selectedDate)}（${WEEKDAYS[date.getDay()]}曜日）`;
    els.selectedDaySubheading.textContent = result
      ? `実働 ${formatDuration(result.actualMinutes)}。入力内容は自動保存されます。`
      : "出勤・退勤・休憩・交通費を入力できます。";
    els.entryList.innerHTML = entryCardTemplate(selectedDate);
  }

  function refreshEntryCard(dateKey) {
    const card = els.entryList.querySelector(`[data-date="${dateKey}"]`);
    if (!card) return;
    const entry = getEntry(dateKey);
    const result = calculateEntry(entry);
    card.classList.toggle("is-complete", Boolean(result));
    const actual = card.querySelector(".actual-time strong");
    const message = card.querySelector(".entry-message");
    if (actual) actual.textContent = result ? formatDuration(result.actualMinutes) : "—";
    if (message) {
      if (result && result.breakTooLong) message.textContent = "休憩が勤務時間を超えています";
      else if (entry.start && !entry.end) message.textContent = "退勤を入力すると計算します";
      else if (!entry.start && entry.end) message.textContent = "出勤を入力してください";
      else message.textContent = "";
    }
    card.querySelectorAll(".break-chip").forEach((chip) => {
      const active = Number(chip.dataset.minutes) === entry.breakMinutes;
      chip.classList.toggle("is-active", active);
      chip.setAttribute("aria-pressed", String(active));
    });
    const customInput = card.querySelector(".number-input");
    if (customInput && QUICK_BREAKS.includes(entry.breakMinutes)) customInput.value = "";
    else if (customInput) customInput.value = entry.breakMinutes || "";
  }

  function renderSummary() {
    const summary = calculateMonth();
    els.workdaySummary.textContent = `${summary.workdays}日`;
    els.minutesSummary.textContent = formatDuration(summary.totalMinutes);
    els.salarySummary.textContent = formatCurrency(summary.salary);
    els.transportSummary.textContent = formatCurrency(summary.transport);
    els.totalSummary.textContent = formatCurrency(summary.total);
    els.salarySummaryNote.textContent = summary.settings.payMode === "daily" ? `日給 ${formatCurrency(summary.settings.dailyWage)} × ${summary.workdays}日` : `時給 ${formatCurrency(summary.settings.hourlyWage)} × 実働`;
    els.transportSummaryNote.textContent = `日額 ${formatCurrency(summary.settings.dailyTransport)} × ${summary.transportDays}日 ＋ 月額`;
    els.monthHeading.textContent = formatMonthTitle(state.currentMonth);
    els.monthDescription.textContent = summary.workdays > 0
      ? `${summary.workdays}日分を入力済み。内容はこの端末に自動保存されます。`
      : "入力内容はこの端末に自動保存されます。";
  }

  function renderSettings() {
    const settings = getMonthSettings();
    const payModeInput = els.settingsForm.querySelector(`input[name="payMode"][value="${settings.payMode}"]`);
    els.settingsForm.querySelectorAll('input[name="payMode"]').forEach((input) => {
      input.checked = input === payModeInput;
    });
    els.workerName.value = state.profile?.name || "";
    els.hourlyWage.value = settings.hourlyWage || "";
    els.dailyWage.value = settings.dailyWage || "";
    els.dailyTransport.value = settings.dailyTransport || "";
    els.monthlyTransport.value = settings.monthlyTransport || "";
    els.settingsMonthLabel.textContent = `${formatMonthTitle(state.currentMonth)}に適用`;
  }

  function renderPrint() {
    const summary = calculateMonth();
    els.printTitle.textContent = `勤怠ノート — ${formatMonthTitle(state.currentMonth)}`;
    const workerName = normalizeName(state.profile?.name);
    els.printWorkerName.textContent = workerName ? `氏名：${workerName}` : "";
    els.printWorkerName.hidden = !workerName;
    els.printDate.textContent = formatOutputDate();
    els.printSummary.innerHTML = [
      ["出勤日数", `${summary.workdays}日`],
      ["総勤務時間", formatDuration(summary.totalMinutes)],
      ["給与", formatCurrency(summary.salary)],
      ["交通費", formatCurrency(summary.transport)],
      ["支給合計", formatCurrency(summary.total)],
    ].map(([label, value]) => `<div class="print-summary-item"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join("");

    const rows = [];
    for (let day = 1; day <= getDaysInMonth(state.currentMonth); day += 1) {
      const dateKey = getDateKey(state.currentMonth, day);
      const date = getDateFromKey(dateKey);
      const entry = getEntry(dateKey);
      const result = calculateEntry(entry);
      rows.push(`
        <tr>
          <td>${escapeHtml(formatDateLabel(dateKey))}</td>
          <td>${WEEKDAYS[date.getDay()]}</td>
          <td>${escapeHtml(entry.start || "—")}</td>
          <td>${escapeHtml(entry.end || "—")}</td>
          <td>${entry.breakMinutes}分</td>
          <td>${escapeHtml(result ? formatDuration(result.actualMinutes) : "—")}</td>
          <td>${result ? (entry.transport === true ? "あり" : "なし") : "—"}</td>
        </tr>
      `);
    }
    els.printRows.innerHTML = rows.join("");
  }

  function renderAll() {
    els.monthInput.value = state.currentMonth;
    renderCalendar();
    renderEntries();
    renderSummary();
    renderSettings();
    renderPrint();
  }

  function showToast(message) {
    if (!els.toast) return;
    window.clearTimeout(toastTimer);
    els.toast.textContent = message;
    els.toast.classList.add("is-visible");
    toastTimer = window.setTimeout(() => els.toast.classList.remove("is-visible"), 2500);
  }

  function setScreen(screenName) {
    const isSettings = screenName === "settings";
    els.attendanceScreen.classList.toggle("is-visible", !isSettings);
    els.attendanceScreen.hidden = isSettings;
    els.settingsScreen.classList.toggle("is-visible", isSettings);
    els.settingsScreen.hidden = !isSettings;
    els.tabButtons.forEach((button) => {
      const active = button.dataset.screen === screenName;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", String(active));
    });
    if (isSettings) renderSettings();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function changeMonth(monthKey) {
    if (!isMonthKey(monthKey)) return;
    state.currentMonth = monthKey;
    selectedDate = getInitialSelectedDate(monthKey);
    getMonthRecord(monthKey);
    saveState();
    renderAll();
  }

  function shiftMonth(offset) {
    const { year, month } = getMonthParts(state.currentMonth);
    const shifted = new Date(year, month - 1 + offset, 1);
    changeMonth(getMonthKey(shifted));
  }

  function currentTimeValue() {
    const now = new Date();
    return `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  }

  function handleEntryFieldChange(target) {
    const dateKey = target.dataset.date;
    const field = target.dataset.field;
    if (!dateKey || !field) return;
    const value = field === "transport" ? target.checked : target.value;
    updateEntry(dateKey, field, value);
    setSaveStatus("保存中", "saving");
    saveState();
    refreshEntryCard(dateKey);
    renderCalendar();
    renderSummary();
    renderPrint();
  }

  function handleEntryClick(event) {
    const calendarTarget = event.target.closest("[data-calendar-date]");
    if (calendarTarget) {
      const dateKey = calendarTarget.dataset.calendarDate;
      if (!isDateKeyForMonth(dateKey, state.currentMonth)) return;
      selectedDate = dateKey;
      renderCalendar();
      renderEntries();
      window.setTimeout(() => els.entryList.scrollIntoView({ behavior: "smooth", block: "nearest" }), 0);
      return;
    }

    const actionTarget = event.target.closest("[data-action]");
    if (!actionTarget) return;
    const dateKey = actionTarget.dataset.date;
    if (!dateKey) return;

    if (actionTarget.dataset.action === "delete-entry") {
      if (!isDateKeyForMonth(dateKey, state.currentMonth)) return;
      const record = getMonthRecord();
      if (!record.entries[dateKey]) {
        showToast("この日には入力がありません");
        return;
      }
      if (!window.confirm(`${formatDateLabel(dateKey)}の出勤・退勤・休憩・交通費を削除しますか？`)) return;
      delete record.entries[dateKey];
      saveState();
      renderCalendar();
      renderEntries();
      renderSummary();
      renderPrint();
      els.entryList.querySelector('[data-action="delete-entry"]')?.focus();
      showToast(`${formatDateLabel(dateKey)}の入力を削除しました`);
      return;
    }

    if (actionTarget.dataset.action === "set-break") {
      updateEntry(dateKey, "breakMinutes", actionTarget.dataset.minutes);
      saveState();
      refreshEntryCard(dateKey);
      renderCalendar();
      renderSummary();
      renderPrint();
      return;
    }

    if (actionTarget.dataset.action === "now") {
      const field = actionTarget.dataset.target;
      const input = els.entryList.querySelector(`input[data-date="${dateKey}"][data-field="${field}"]`);
      if (!input) return;
      const value = currentTimeValue();
      input.value = value;
      updateEntry(dateKey, field, value);
      saveState();
      refreshEntryCard(dateKey);
      renderCalendar();
      renderSummary();
      renderPrint();
      input.focus();
      showToast(`${field === "start" ? "出勤" : "退勤"}に現在時刻を入力しました`);
    }
  }

  function readSettingsForm() {
    const payMode = els.settingsForm.querySelector('input[name="payMode"]:checked')?.value === "daily" ? "daily" : "hourly";
    return {
      payMode,
      hourlyWage: numberOrZero(els.hourlyWage.value),
      dailyWage: numberOrZero(els.dailyWage.value),
      dailyTransport: numberOrZero(els.dailyTransport.value),
      monthlyTransport: numberOrZero(els.monthlyTransport.value),
    };
  }

  function handleSettingsSubmit(event) {
    event.preventDefault();
    const settings = readSettingsForm();
    state.profile = { name: normalizeName(els.workerName.value) };
    state.settings = { ...settings };
    getMonthRecord().settings = { ...settings };
    saveState();
    renderSummary();
    renderPrint();
    renderSettings();
    showToast("設定を保存しました");
  }

  function csvCell(value) {
    return `"${String(value ?? "").replaceAll('"', '""')}"`;
  }

  function downloadBlob(content, filename, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportCsv() {
    const summary = calculateMonth();
    const rows = [
      ["勤怠ノート", formatMonthTitle(state.currentMonth)],
      ["出勤日数", `${summary.workdays}日`],
      ["総勤務時間", formatDuration(summary.totalMinutes)],
      ["給与", formatCurrency(summary.salary)],
      ["交通費", formatCurrency(summary.transport)],
      ["支給合計", formatCurrency(summary.total)],
      [],
      ["日付", "曜日", "出勤時刻", "退勤時刻", "休憩（分）", "実働", "交通費"],
    ];

    for (let day = 1; day <= getDaysInMonth(state.currentMonth); day += 1) {
      const dateKey = getDateKey(state.currentMonth, day);
      const date = getDateFromKey(dateKey);
      const entry = getEntry(dateKey);
      const result = calculateEntry(entry);
      rows.push([
        `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`,
        `${WEEKDAYS[date.getDay()]}曜日`,
        entry.start,
        entry.end,
        entry.breakMinutes,
        result ? formatDuration(result.actualMinutes) : "",
        result ? (entry.transport === true ? "あり" : "なし") : "",
      ]);
    }

    const csv = `\ufeff${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
    downloadBlob(csv, `勤怠ノート-${state.currentMonth}.csv`, "text/csv;charset=utf-8");
    showToast("CSVを出力しました");
  }

  function buildBackup() {
    return {
      app: "勤怠ノート",
      version: APP_VERSION,
      exportedAt: new Date().toISOString(),
      currentMonth: state.currentMonth,
      profile: state.profile,
      settings: state.settings,
      months: state.months,
    };
  }

  function exportBackup() {
    const backup = JSON.stringify(buildBackup(), null, 2);
    const date = new Date();
    const filename = `勤怠ノート-backup-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}.json`;
    downloadBlob(backup, filename, "application/json;charset=utf-8");
    showToast("バックアップを書き出しました");
  }

  async function importBackup(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== "object" || !parsed.months || typeof parsed.months !== "object") {
        throw new Error("invalid backup");
      }
      const shouldReplace = window.confirm("現在のデータをバックアップの内容に置き換えます。続けますか？");
      if (!shouldReplace) return;
      state = normalizeState(parsed);
      getMonthRecord();
      selectedDate = getInitialSelectedDate(state.currentMonth);
      saveState();
      renderAll();
      showToast("バックアップを読み込みました");
    } catch (error) {
      showToast("バックアップを読み込めませんでした");
    } finally {
      els.backupFileInput.value = "";
    }
  }

  function printCurrentMonth() {
    renderPrint();
    window.setTimeout(() => window.print(), 60);
  }

  function registerWebMcp() {
    const context = document.modelContext;
    if (!context || typeof context.registerTool !== "function") return;
    const lifecycle = new AbortController();

    try {
      void Promise.resolve(context.registerTool({
        name: "get_month_attendance_summary",
        title: "月の勤怠集計を確認",
        description: "指定した月の出勤日数・総勤務時間・給与・交通費・支給合計を確認します。",
        inputSchema: {
          type: "object",
          properties: { month: { type: "string", pattern: "^\\d{4}-(0[1-9]|1[0-2])$" } },
          required: ["month"],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true, untrustedContentHint: false },
        execute(input) {
          const month = input?.month || state.currentMonth;
          if (!isMonthKey(month)) throw new Error("month must be YYYY-MM");
          const summary = calculateMonth(month);
          return {
            month,
            workdays: summary.workdays,
            totalMinutes: summary.totalMinutes,
            salary: Math.round(summary.salary),
            transport: Math.round(summary.transport),
            total: Math.round(summary.total),
          };
        },
      }, { signal: lifecycle.signal })).catch(() => {});

      void Promise.resolve(context.registerTool({
        name: "update_attendance_entry",
        title: "勤怠を記録",
        description: "指定した月日の出勤・退勤・休憩・交通費を記録し、画面と端末内保存を更新します。",
        inputSchema: {
          type: "object",
          properties: {
            month: { type: "string", pattern: "^\\d{4}-(0[1-9]|1[0-2])$" },
            date: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
            start: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" },
            end: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" },
            breakMinutes: { type: "integer", minimum: 0, maximum: 1440 },
            transport: { type: "boolean" },
          },
          required: ["month", "date", "start", "end", "breakMinutes", "transport"],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false, untrustedContentHint: false },
        execute(input) {
          if (!input || !isMonthKey(input.month) || !isDateKeyForMonth(input.date, input.month)) throw new Error("invalid month or date");
          if (normalizeTime(input.start) !== input.start || normalizeTime(input.end) !== input.end) throw new Error("invalid time");
          if (!Number.isInteger(input.breakMinutes) || input.breakMinutes < 0 || input.breakMinutes > 1440) throw new Error("invalid breakMinutes");
          state.currentMonth = input.month;
          selectedDate = input.date;
          updateEntry(input.date, "start", input.start, input.month);
          updateEntry(input.date, "end", input.end, input.month);
          updateEntry(input.date, "breakMinutes", input.breakMinutes, input.month);
          updateEntry(input.date, "transport", input.transport, input.month);
          saveState();
          renderAll();
          const result = calculateEntry(getEntry(input.date, input.month));
          return { month: input.month, date: input.date, actualMinutes: result?.actualMinutes ?? 0, saved: true };
        },
      }, { signal: lifecycle.signal })).catch(() => {});
    } catch (error) {
      // WebMCP is optional; unsupported browsers continue to work normally.
    }
  }

  function init() {
    state = loadState();
    els = {
      saveStatus: document.getElementById("saveStatus"),
      monthHeading: document.getElementById("monthHeading"),
      monthDescription: document.getElementById("monthDescription"),
      monthInput: document.getElementById("monthInput"),
      previousMonthButton: document.getElementById("previousMonthButton"),
      nextMonthButton: document.getElementById("nextMonthButton"),
      todayMonthButton: document.getElementById("todayMonthButton"),
      calendarGrid: document.getElementById("calendarGrid"),
      entryList: document.getElementById("entryList"),
      selectedDayHeading: document.getElementById("selectedDayHeading"),
      selectedDaySubheading: document.getElementById("selectedDaySubheading"),
      workdaySummary: document.getElementById("workdaySummary"),
      minutesSummary: document.getElementById("minutesSummary"),
      salarySummary: document.getElementById("salarySummary"),
      transportSummary: document.getElementById("transportSummary"),
      totalSummary: document.getElementById("totalSummary"),
      salarySummaryNote: document.getElementById("salarySummaryNote"),
      transportSummaryNote: document.getElementById("transportSummaryNote"),
      attendanceScreen: document.getElementById("attendanceScreen"),
      settingsScreen: document.getElementById("settingsScreen"),
      tabButtons: Array.from(document.querySelectorAll('.tab-button[role="tab"]')),
      settingsForm: document.getElementById("settingsForm"),
      workerName: document.getElementById("workerName"),
      hourlyWage: document.getElementById("hourlyWage"),
      dailyWage: document.getElementById("dailyWage"),
      dailyTransport: document.getElementById("dailyTransport"),
      monthlyTransport: document.getElementById("monthlyTransport"),
      settingsMonthLabel: document.getElementById("settingsMonthLabel"),
      printTitle: document.getElementById("printTitle"),
      printWorkerName: document.getElementById("printWorkerName"),
      printDate: document.getElementById("printDate"),
      printSummary: document.getElementById("printSummary"),
      printRows: document.getElementById("printRows"),
      toast: document.getElementById("toast"),
      backupFileInput: document.getElementById("backupFileInput"),
    };

    document.querySelectorAll("[data-screen]").forEach((button) => {
      button.addEventListener("click", () => setScreen(button.dataset.screen));
    });
    els.monthInput.addEventListener("change", () => changeMonth(els.monthInput.value));
    els.previousMonthButton.addEventListener("click", () => shiftMonth(-1));
    els.nextMonthButton.addEventListener("click", () => shiftMonth(1));
    els.todayMonthButton.addEventListener("click", () => changeMonth(getMonthKey(new Date())));
    els.calendarGrid.addEventListener("click", handleEntryClick);
    els.entryList.addEventListener("click", handleEntryClick);
    els.entryList.addEventListener("input", (event) => {
      if (event.target.matches("[data-field]")) handleEntryFieldChange(event.target);
    });
    els.entryList.addEventListener("change", (event) => {
      if (event.target.matches("[data-field]")) handleEntryFieldChange(event.target);
    });
    els.settingsForm.addEventListener("submit", handleSettingsSubmit);
    document.getElementById("csvButton").addEventListener("click", exportCsv);
    document.getElementById("printButton").addEventListener("click", printCurrentMonth);
    document.getElementById("exportBackupButton").addEventListener("click", exportBackup);
    document.getElementById("importBackupButton").addEventListener("click", () => els.backupFileInput.click());
    els.backupFileInput.addEventListener("change", () => importBackup(els.backupFileInput.files?.[0]));

    getMonthRecord();
    selectedDate = getInitialSelectedDate(state.currentMonth);
    renderAll();
    setSaveStatus("保存済み");
    registerWebMcp();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
