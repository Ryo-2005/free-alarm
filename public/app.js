'use strict';

const STORAGE_KEY = 'free-alarm:alarms:v1';
const DAY_LABELS = ['日', '月', '火', '水', '木', '金', '土'];

const elements = {
  clockText: document.querySelector('#clockText'),
  nextAlarmText: document.querySelector('#nextAlarmText'),
  nextAlarmSub: document.querySelector('#nextAlarmSub'),
  notifyButton: document.querySelector('#notifyButton'),
  addButton: document.querySelector('#addButton'),
  alarmForm: document.querySelector('#alarmForm'),
  alarmId: document.querySelector('#alarmId'),
  alarmLabel: document.querySelector('#alarmLabel'),
  alarmTime: document.querySelector('#alarmTime'),
  alarmTone: document.querySelector('#alarmTone'),
  snoozeMinutes: document.querySelector('#snoozeMinutes'),
  dayButtons: document.querySelector('#dayButtons'),
  cancelEditButton: document.querySelector('#cancelEditButton'),
  alarmCount: document.querySelector('#alarmCount'),
  alarmList: document.querySelector('#alarmList'),
  ringDialog: document.querySelector('#ringDialog'),
  ringTitle: document.querySelector('#ringTitle'),
  ringTime: document.querySelector('#ringTime'),
  snoozeButton: document.querySelector('#snoozeButton'),
  stopButton: document.querySelector('#stopButton'),
};

let alarms = [];
let selectedDays = [];
let activeAlarm = null;
let audioContext = null;
let soundTimer = null;

function loadAlarms() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveAlarms() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(alarms));
}

function makeId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function pad(value) {
  return String(value).padStart(2, '0');
}

function todayValue(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatClock(date) {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function getAlarmDate(alarm, from = new Date()) {
  const [hours, minutes] = alarm.time.split(':').map(Number);
  const repeatDays = alarm.days || [];

  for (let offset = 0; offset < 8; offset += 1) {
    const candidate = new Date(from);
    candidate.setDate(from.getDate() + offset);
    candidate.setHours(hours, minutes, 0, 0);

    const isTodayPast = offset === 0 && candidate <= from;
    const matchesRepeat = repeatDays.length === 0 || repeatDays.includes(candidate.getDay());
    const alreadyRangToday = repeatDays.length === 0 && alarm.lastFiredDate === todayValue(candidate);

    if (!isTodayPast && matchesRepeat && !alreadyRangToday) return candidate;
  }

  return null;
}

function getNextAlarm() {
  return alarms
    .filter((alarm) => alarm.enabled)
    .map((alarm) => ({ alarm, date: getAlarmDate(alarm) }))
    .filter((item) => item.date)
    .sort((a, b) => a.date - b.date)[0] || null;
}

function formatRelative(date) {
  const diffMinutes = Math.max(0, Math.round((date.getTime() - Date.now()) / 60000));
  if (diffMinutes < 1) return 'まもなく';
  const days = Math.floor(diffMinutes / 1440);
  const hours = Math.floor((diffMinutes % 1440) / 60);
  const minutes = diffMinutes % 60;
  const parts = [];
  if (days) parts.push(`${days}日`);
  if (hours) parts.push(`${hours}時間`);
  if (minutes || !parts.length) parts.push(`${minutes}分`);
  return `あと${parts.join('')}`;
}

function describeDays(days) {
  if (!days || days.length === 0) return '一回だけ';
  if (days.length === 7) return '毎日';
  if ([1, 2, 3, 4, 5].every((day) => days.includes(day)) && days.length === 5) return '平日';
  if ([0, 6].every((day) => days.includes(day)) && days.length === 2) return '週末';
  return days.map((day) => DAY_LABELS[day]).join('・');
}

function updateDayButtons() {
  [...elements.dayButtons.querySelectorAll('button')].forEach((button) => {
    const day = Number(button.dataset.day);
    button.classList.toggle('is-selected', selectedDays.includes(day));
  });
}

function resetForm() {
  elements.alarmId.value = '';
  elements.alarmLabel.value = '';
  elements.alarmTime.value = `${pad(new Date().getHours())}:00`;
  elements.alarmTone.value = 'soft';
  elements.snoozeMinutes.value = '5';
  selectedDays = [];
  updateDayButtons();
}

function renderNextAlarm() {
  const next = getNextAlarm();
  if (!next) {
    elements.nextAlarmText.textContent = 'まだありません';
    elements.nextAlarmSub.textContent = '好きな時間・曜日・音で作れます。';
    return;
  }

  elements.nextAlarmText.textContent = next.alarm.time;
  elements.nextAlarmSub.textContent = `${next.alarm.label || 'アラーム'} / ${formatRelative(next.date)} / ${describeDays(next.alarm.days)}`;
}

function renderAlarms() {
  const sorted = [...alarms].sort((a, b) => a.time.localeCompare(b.time));
  elements.alarmCount.textContent = `${sorted.length}件`;
  renderNextAlarm();

  if (!sorted.length) {
    elements.alarmList.innerHTML = '<div class="empty-state">まだアラームがありません。</div>';
    return;
  }

  elements.alarmList.replaceChildren(
    ...sorted.map((alarm) => {
      const card = document.createElement('article');
      card.className = 'alarm-card';

      const time = document.createElement('div');
      time.className = 'alarm-time';
      time.textContent = alarm.time;

      const info = document.createElement('div');
      info.className = 'alarm-info';
      const title = document.createElement('strong');
      title.textContent = alarm.label || 'アラーム';
      const detail = document.createElement('span');
      detail.textContent = `${describeDays(alarm.days)} / ${alarm.snoozeMinutes ? `スヌーズ${alarm.snoozeMinutes}分` : 'スヌーズなし'} / ${toneLabel(alarm.tone)}`;
      info.append(title, detail);

      const controls = document.createElement('div');
      controls.className = 'alarm-controls';
      controls.append(makeSwitch(alarm), makeButton('編集', '✎', () => editAlarm(alarm.id)), makeButton('削除', '×', () => deleteAlarm(alarm.id), 'delete'));

      card.append(time, info, controls);
      return card;
    }),
  );
}

function makeSwitch(alarm) {
  const label = document.createElement('label');
  label.className = 'switch';
  label.title = alarm.enabled ? 'オン' : 'オフ';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = alarm.enabled;
  input.addEventListener('change', () => {
    alarm.enabled = input.checked;
    saveAlarms();
    renderAlarms();
  });
  const visual = document.createElement('span');
  label.append(input, visual);
  return label;
}

function makeButton(label, symbol, onClick, extraClass = '') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `mini-button ${extraClass}`.trim();
  button.title = label;
  button.setAttribute('aria-label', label);
  button.textContent = symbol;
  button.addEventListener('click', onClick);
  return button;
}

function toneLabel(tone) {
  return {
    soft: 'やさしい音',
    bright: 'はっきり音',
    deep: '低めの音',
    silent: '通知だけ',
  }[tone] || 'やさしい音';
}

function editAlarm(id) {
  const alarm = alarms.find((item) => item.id === id);
  if (!alarm) return;
  elements.alarmId.value = alarm.id;
  elements.alarmLabel.value = alarm.label || '';
  elements.alarmTime.value = alarm.time;
  elements.alarmTone.value = alarm.tone || 'soft';
  elements.snoozeMinutes.value = String(alarm.snoozeMinutes || 0);
  selectedDays = [...(alarm.days || [])];
  updateDayButtons();
  elements.alarmLabel.focus();
}

function deleteAlarm(id) {
  alarms = alarms.filter((alarm) => alarm.id !== id);
  saveAlarms();
  renderAlarms();
}

function saveFromForm(event) {
  event.preventDefault();
  const id = elements.alarmId.value || makeId();
  const existing = alarms.find((alarm) => alarm.id === id);
  const alarm = {
    id,
    label: elements.alarmLabel.value.trim(),
    time: elements.alarmTime.value,
    tone: elements.alarmTone.value,
    snoozeMinutes: Number(elements.snoozeMinutes.value),
    days: [...selectedDays].sort((a, b) => a - b),
    enabled: existing ? existing.enabled : true,
    lastFiredAt: existing ? existing.lastFiredAt : null,
    lastFiredDate: existing ? existing.lastFiredDate : null,
  };

  if (existing) {
    alarms = alarms.map((item) => (item.id === id ? alarm : item));
  } else {
    alarms.push(alarm);
  }

  saveAlarms();
  resetForm();
  renderAlarms();
}

function checkAlarms() {
  const now = new Date();
  const currentMinute = `${todayValue(now)} ${pad(now.getHours())}:${pad(now.getMinutes())}`;

  alarms.forEach((alarm) => {
    if (!alarm.enabled) return;
    const alarmMinute = `${todayValue(now)} ${alarm.time}`;
    const dayMatches = !alarm.days.length || alarm.days.includes(now.getDay());
    if (dayMatches && alarmMinute === currentMinute && alarm.lastFiredAt !== currentMinute) {
      alarm.lastFiredAt = currentMinute;
      alarm.lastFiredDate = todayValue(now);
      saveAlarms();
      ring(alarm);
    }
  });
}

function ensureAudioContext() {
  if (!audioContext) {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (audioContext.state === 'suspended') audioContext.resume();
  return audioContext;
}

function playTone(tone) {
  if (tone === 'silent') return;
  const context = ensureAudioContext();
  const presets = {
    soft: [523.25, 659.25],
    bright: [880, 1174.66],
    deep: [220, 329.63],
  };
  const frequencies = presets[tone] || presets.soft;
  let step = 0;

  stopSound();
  soundTimer = window.setInterval(() => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = frequencies[step % frequencies.length];
    oscillator.type = tone === 'deep' ? 'triangle' : 'sine';
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.2, context.currentTime + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.42);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.45);
    step += 1;
  }, 650);
}

function stopSound() {
  if (soundTimer) {
    window.clearInterval(soundTimer);
    soundTimer = null;
  }
}

function ring(alarm) {
  activeAlarm = alarm;
  elements.ringTitle.textContent = alarm.label || 'アラーム';
  elements.ringTime.textContent = alarm.time;
  elements.snoozeButton.hidden = !alarm.snoozeMinutes;

  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification(alarm.label || 'アラーム', {
      body: `${alarm.time} になりました`,
      tag: `alarm-${alarm.id}`,
    });
  }

  playTone(alarm.tone);
  if (!elements.ringDialog.open) elements.ringDialog.showModal();
  renderAlarms();
}

function stopRing() {
  stopSound();
  activeAlarm = null;
  if (elements.ringDialog.open) elements.ringDialog.close();
}

function snoozeActiveAlarm() {
  if (!activeAlarm || !activeAlarm.snoozeMinutes) return;
  const next = new Date(Date.now() + activeAlarm.snoozeMinutes * 60000);
  activeAlarm.time = `${pad(next.getHours())}:${pad(next.getMinutes())}`;
  activeAlarm.days = [];
  activeAlarm.enabled = true;
  activeAlarm.lastFiredAt = null;
  activeAlarm.lastFiredDate = null;
  saveAlarms();
  stopRing();
  renderAlarms();
}

async function requestNotifications() {
  if (!('Notification' in window)) return;
  if (Notification.permission !== 'granted') {
    await Notification.requestPermission();
  }
}

function tick() {
  const now = new Date();
  elements.clockText.textContent = formatClock(now);
  renderNextAlarm();
  checkAlarms();
}

elements.dayButtons.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-day]');
  if (!button) return;
  const day = Number(button.dataset.day);
  selectedDays = selectedDays.includes(day)
    ? selectedDays.filter((item) => item !== day)
    : [...selectedDays, day].sort((a, b) => a - b);
  updateDayButtons();
});

elements.alarmForm.addEventListener('submit', saveFromForm);
elements.cancelEditButton.addEventListener('click', resetForm);
elements.addButton.addEventListener('click', () => {
  resetForm();
  elements.alarmLabel.focus();
});
elements.notifyButton.addEventListener('click', requestNotifications);
elements.stopButton.addEventListener('click', stopRing);
elements.snoozeButton.addEventListener('click', snoozeActiveAlarm);

alarms = loadAlarms();
resetForm();
renderAlarms();
tick();
window.setInterval(tick, 1000);
