/* =====================================================================
 * app.js — интерфейс приложения «Учёт выпитой воды»
 * Экраны: Авторизация, Главный, Статистика, История, Настройки, Профиль
 * ===================================================================== */

(() => {
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  let user = null;          // текущий пользователь
  let statsPeriod = 'today';

  /* ================= УТИЛИТЫ ================= */

  const fmt = (n) => Math.round(n).toLocaleString('ru-RU');

  const startOfDay = (d) => {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  };

  const dayKey = (iso) => {
    const d = new Date(iso);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const RU_DAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

  const fmtDateTime = (iso) => {
    const d = new Date(iso);
    const date = d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    return `${date} ${time}`;
  };

  function toast(text) {
    const el = $('#toast');
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add('hidden'), 2200);
  }

  /* ================= МОДАЛЬНОЕ ОКНО ================= */

  let modalOnOk = null;

  function openModal({ title, body, okText = 'Сохранить', onOk, danger = false }) {
    $('#modalTitle').textContent = title;
    $('#modalBody').innerHTML = body;
    const ok = $('#modalOk');
    ok.textContent = okText;
    ok.className = danger ? 'btn btn-danger' : 'btn btn-primary';
    ok.style.marginTop = '0';
    modalOnOk = onOk;
    $('#modal').classList.remove('hidden');
  }

  function closeModal() {
    $('#modal').classList.add('hidden');
    modalOnOk = null;
  }

  $('#modalCancel').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
  $('#modalOk').addEventListener('click', async () => {
    if (modalOnOk && (await modalOnOk()) === false) return; // валидация не прошла
    closeModal();
  });

  /* ================= АВТОРИЗАЦИЯ ================= */

  function showAuthMessage(text, isError = false) {
    const el = $('#authMessage');
    el.textContent = text;
    el.classList.toggle('error', isError);
    el.classList.remove('hidden');
  }

  function showAuthForm(name) {
    $('#loginForm').classList.toggle('hidden', name !== 'login');
    $('#registerForm').classList.toggle('hidden', name !== 'register');
    $('#resetForm').classList.toggle('hidden', name !== 'reset');
    $('#resetStep1').classList.remove('hidden');
    $('#resetStep2').classList.add('hidden');
    $('#authMessage').classList.add('hidden');
  }

  $$('.auth-link').forEach((link) => {
    link.addEventListener('click', () => showAuthForm(link.dataset.authTab));
  });

  /* Предпросмотр пароля (показ/скрытие) на экранах входа и регистрации */
  $$('.pwd-toggle').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.target);
      if (!input) return;
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      btn.classList.toggle('visible', !showing);
      btn.setAttribute('aria-label', showing ? 'Показать пароль' : 'Скрыть пароль');
    });
  });

  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      user = await Store.login($('#loginEmail').value, $('#loginPassword').value);
      enterApp();
    } catch (err) {
      showAuthMessage(err.message, true);
    }
  });

  $('#registerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('#regEmail').value;
    const p1 = $('#regPassword').value;
    const p2 = $('#regPassword2').value;
    if (p1.length < 6) return showAuthMessage('Пароль должен содержать минимум 6 символов', true);
    if (p1 !== p2) return showAuthMessage('Пароли не совпадают', true);
    try {
      user = await Store.register(email, p1);
      enterApp();
    } catch (err) {
      showAuthMessage(err.message, true);
    }
  });

  let pendingResetEmail = '';

  $('#resetForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!$('#resetStep1').classList.contains('hidden')) {
      // Шаг 1 — запрос кода
      // Кнопка имеет formnovalidate, поэтому поле email проверяем сами
      const email = $('#resetEmail').value.trim();
      if (!email) return showAuthMessage('Укажите email', true);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showAuthMessage('Проверьте формат email', true);
      pendingResetEmail = email;
      try {
        const code = Store.createResetCode(pendingResetEmail);
        $('#resetCodeShown').textContent = code;
        $('#resetStep1').classList.add('hidden');
        $('#resetStep2').classList.remove('hidden');
        showAuthMessage('Код отправлен на ' + pendingResetEmail + ' (в демо показан на экране)');
      } catch (err) {
        showAuthMessage(err.message, true);
      }
    } else {
      // Шаг 2 — смена пароля
      const code = $('#resetCode').value;
      const np = $('#resetNewPassword').value;
      if (np.length < 6) return showAuthMessage('Новый пароль должен содержать минимум 6 символов', true);
      Store.resetPassword(pendingResetEmail, code, np)
        .then(() => {
          showAuthMessage('Пароль успешно изменён. Теперь войдите.');
          $('#resetStep1').classList.remove('hidden');
          $('#resetStep2').classList.add('hidden');
          showAuthForm('login');
          $('#loginEmail').value = pendingResetEmail;
          $('#loginPassword').value = '';
        })
        .catch((err) => showAuthMessage(err.message, true));
    }
  });

  /* ================= НАВИГАЦИЯ ================= */

  function switchView(name) {
    $$('.view').forEach((v) => v.classList.toggle('hidden', v.id !== `view-${name}`));
    $$('.nav-btn, .bn-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
    if (name === 'stats') renderStats();
    if (name === 'history') renderHistory();
    if (name === 'settings') renderSettings();
    if (name === 'profile') renderProfile();
    if (name === 'main') renderMain();
    window.scrollTo({ top: 0 });
  }

  /* Брендбук: линейные иконки толщиной 1.75, без заливки, stroke = currentColor */
  const NAV_ICONS = {
    main: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-5.5 8-11a8 8 0 1 0-16 0c0 5.5 8 11 8 11z"/></svg>',
    stats: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><rect x="6" y="9" width="3" height="6" rx="1"/><rect x="11.5" y="5" width="3" height="10" rx="1"/><rect x="17" y="7" width="3" height="8" rx="1"/></svg>',
    history: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/></svg>',
    profile: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>',
  };

  $$('.nav-btn, .bn-btn').forEach((b) => {
    const icon = NAV_ICONS[b.dataset.view];
    if (!icon) return;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.75');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.classList.add('nav-icon');
    svg.innerHTML = icon.replace(/^<svg[^>]*>|<\/svg>$/g, '');
    b.insertBefore(svg, b.firstChild);
    b.addEventListener('click', () => switchView(b.dataset.view));
  });

  /* ================= ГЛАВНЫЙ ЭКРАН ================= */

  function entries() {
    return Store.getEntries(user.id);
  }

  function totalToday() {
    const today = dayKey(new Date().toISOString());
    return entries()
      .filter((e) => dayKey(e.createdAt) === today)
      .reduce((s, e) => s + e.amountMl, 0);
  }

  /* ================= ДНЕВНАЯ ЦЕЛЬ (дополнение № 2) ================= */

  const SPARK_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z"/></svg>';
  const RING_RADIUS = 54;
  const RING_C = 2 * Math.PI * RING_RADIUS;

  function goalFlagKey() {
    return `wt_goal_done_${user.id}_${dayKey(new Date().toISOString())}`;
  }

  function isGoalDoneToday() {
    return localStorage.getItem(goalFlagKey()) === '1';
  }

  function setGoalDoneToday() {
    localStorage.setItem(goalFlagKey(), '1');
  }

  /* Цель достигнута сегодня (вычисляется на клиенте, флаг в базу не пишется) */
  function goalReachedToday() {
    const g = Store.getGoalSettings(user.id);
    return !!g.enabled && totalToday() >= g.dailyGoalMl;
  }

  /* Тихая фиксация достижения (без анимации): цель включена/изменена и порог уже пройден */
  function markGoalReachedIfPassed() {
    if (goalReachedToday() && !isGoalDoneToday()) setGoalDoneToday();
  }

  /* Первое достижение цели за день — праздничная анимация (~2 с, один раз в день) */
  function checkGoalCelebration(prevTotal) {
    const g = Store.getGoalSettings(user.id);
    if (!g.enabled) return;
    const now = totalToday();
    if (now >= g.dailyGoalMl && prevTotal < g.dailyGoalMl && !isGoalDoneToday()) {
      setGoalDoneToday();
      showCelebration();
    }
  }

  function showCelebration() {
    const box = $('#celebration');
    const sparks = $('#celebrationSparks');
    sparks.innerHTML = '';
    const count = 14;
    for (let i = 0; i < count; i++) {
      const s = document.createElement('div');
      s.className = 'spark';
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const dist = 90 + Math.random() * 70;
      s.style.setProperty('--dx', `${Math.round(Math.cos(angle) * dist)}px`);
      s.style.setProperty('--dy', `${Math.round(Math.sin(angle) * dist)}px`);
      s.style.animationDelay = `${(Math.random() * 0.25).toFixed(2)}s`;
      s.innerHTML = SPARK_SVG;
      sparks.appendChild(s);
    }
    box.classList.remove('hidden');
    clearTimeout(showCelebration._t);
    showCelebration._t = setTimeout(() => box.classList.add('hidden'), 2200);
  }

  $('#celebration').addEventListener('click', () => {
    clearTimeout(showCelebration._t);
    $('#celebration').classList.add('hidden');
  });

  /* Кольцо прогресса на главном экране (при включённой цели) */
  function renderGoalWidget(total) {
    const goal = Store.getGoalSettings(user.id);
    const block = $('#goalBlock');
    const amountRow = $('#widgetAmountRow');
    if (!goal.enabled) {
      block.classList.add('hidden');
      amountRow.classList.remove('hidden');
      return;
    }
    amountRow.classList.add('hidden');
    block.classList.remove('hidden');

    const goalV = goal.dailyGoalMl;
    const p = Math.min(1, total / goalV); // при превышении кольцо заполнено на 100 %
    const fill = $('#ringFill');
    fill.style.strokeDasharray = String(RING_C);
    fill.style.strokeDashoffset = String(RING_C * (1 - p));
    $('#goalAmount').textContent = fmt(total);
    $('#goalRingSub').textContent = `из ${fmt(goalV)} мл`;
    $('#goalCaption').textContent = total >= goalV
      ? `${fmt(total)} из ${fmt(goalV)}`
      : `осталось ${fmt(goalV - total)} до ${fmt(goalV)}`;
  }

  function renderMain() {
    const total = totalToday();
    $('#widgetAmount').textContent = fmt(total);
    $('#widgetDate').textContent = new Date().toLocaleDateString('ru-RU', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    });

    const settings = Store.getSettings(user.id);
    $('#widgetBtnAmount').textContent = fmt(settings.widgetAmount);

    renderGoalWidget(total);

    // Быстрые кнопки
    const grid = $('#quickGrid');
    grid.innerHTML = '';
    settings.quickButtons.forEach((amount) => {
      const btn = document.createElement('button');
      btn.className = 'quick-btn';
      btn.textContent = `+${fmt(amount)} мл`;
      btn.addEventListener('click', () => addWater(amount));
      grid.appendChild(btn);
    });
    if (!settings.quickButtons.length) {
      grid.innerHTML = '<p class="hint">Набор быстрых кнопок пуст — настройте его в разделе «Настройки».</p>';
    }
  }

  function addWater(amount) {
    if (!amount || amount < 1 || amount > 100000) {
      toast('Укажите объём от 1 до 100000 мл');
      return;
    }
    const prev = totalToday();
    Store.addEntry(user.id, amount);
    renderMain();
    checkGoalCelebration(prev);
    toast(`Добавлено ${fmt(amount)} мл`);
  }

  $('#manualForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const amount = Number($('#manualAmount').value);
    addWater(amount);
    $('#manualAmount').value = '';
  });

  $('#widgetBtn').addEventListener('click', () => {
    addWater(Store.getSettings(user.id).widgetAmount);
  });

  /* ================= СТАТИСТИКА ================= */

  $('#statsPeriod').addEventListener('click', (e) => {
    const btn = e.target.closest('.seg');
    if (!btn) return;
    $$('#statsPeriod .seg').forEach((s) => s.classList.remove('active'));
    btn.classList.add('active');
    statsPeriod = btn.dataset.period;
    renderStats();
  });

  function periodRange(period) {
    const end = startOfDay(new Date());
    if (period === 'today') return { from: end, to: end, days: 1 };
    const days = period === 'week' ? 7 : 30;
    const from = new Date(end);
    from.setDate(from.getDate() - (days - 1));
    return { from, to: end, days };
  }

  function renderStats() {
    const { from, to, days } = periodRange(statsPeriod);
    const all = entries();
    const inRange = all.filter((e) => {
      const d = startOfDay(new Date(e.createdAt));
      return d >= from && d <= to;
    });

    const sum = inRange.reduce((s, e) => s + e.amountMl, 0);
    const activeDays = new Set(inRange.map((e) => dayKey(e.createdAt))).size;
    const avg = activeDays ? sum / activeDays : 0;

    $('#statSum').textContent = fmt(sum);
    $('#statAvg').textContent = fmt(avg);
    $('#statCount').textContent = fmt(inRange.length);

    const goal = Store.getGoalSettings(user.id);
    const buckets = renderChart(from, days, inRange, goal);

    /* Показатель достижений за период (доп. № 2, п. 4.6) */
    const goalStat = $('#goalStat');
    if (goal.enabled && statsPeriod !== 'today') {
      const reached = buckets.filter((b) => b.sum >= goal.dailyGoalMl).length;
      const pct = Math.round((reached / days) * 100);
      goalStat.textContent = `Цель достигнута: ${reached} из ${days} дней (${pct} %)`;
      goalStat.classList.remove('hidden');
    } else {
      goalStat.classList.add('hidden');
    }
  }

  function renderChart(from, days, items, goal) {
    const chart = $('#chart');
    chart.innerHTML = '';

    // суммы по дням
    const buckets = [];
    for (let i = 0; i < days; i++) {
      const d = new Date(from);
      d.setDate(d.getDate() + i);
      buckets.push({ date: d, key: dayKey(d.toISOString()), sum: 0 });
    }
    items.forEach((e) => {
      const b = buckets.find((x) => x.key === dayKey(e.createdAt));
      if (b) b.sum += e.amountMl;
    });

    const goalOn = !!(goal && goal.enabled);
    const max = Math.max(...buckets.map((b) => b.sum), goalOn ? goal.dailyGoalMl : 0, 1);

    const plot = document.createElement('div');
    plot.className = 'chart-plot';
    const labels = document.createElement('div');
    labels.className = 'chart-labels';

    buckets.forEach((b) => {
      const col = document.createElement('div');
      col.className = 'chart-col';

      const bar = document.createElement('div');
      bar.className = 'chart-bar' + (b.sum > 0 ? ' has-value' : '');
      bar.style.height = b.sum > 0 ? `${Math.max(4, (b.sum / max) * 100)}%` : '3px';
      bar.dataset.tip = `${b.sum} мл`;
      col.appendChild(bar);
      plot.appendChild(col);

      const label = document.createElement('div');
      label.className = 'chart-label';
      label.textContent = days <= 7
        ? RU_DAYS[b.date.getDay()]
        : (b.date.getDate() % 5 === 0 || b.date.getDate() === 1 ? b.date.getDate() : '');
      labels.appendChild(label);
    });

    /* Линия цели: горизонтальный пунктир #0B5ED7 поверх столбцов */
    if (goalOn) {
      const line = document.createElement('div');
      line.className = 'goal-line';
      line.style.bottom = `${Math.min(100, (goal.dailyGoalMl / max) * 100)}%`;
      line.title = `Цель: ${fmt(goal.dailyGoalMl)} мл`;
      plot.appendChild(line);
    }

    if (buckets.every((b) => b.sum === 0)) {
      const empty = document.createElement('div');
      empty.className = 'chart-empty';
      empty.textContent = 'За период нет данных';
      plot.appendChild(empty);
    }

    chart.appendChild(plot);
    chart.appendChild(labels);
    return buckets;
  }

  /* ================= ИСТОРИЯ ================= */

  function renderHistory() {
    const list = $('#historyList');
    const all = [...entries()].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    $('#historyCount').textContent = all.length;
    $('#historyEmpty').classList.toggle('hidden', all.length > 0);
    list.innerHTML = '';

    all.forEach((e) => {
      const li = document.createElement('li');
      li.className = 'history-item';
      li.innerHTML = `
        <div>
          <div class="entry-amount">${fmt(e.amountMl)} мл</div>
          <div class="entry-date">${fmtDateTime(e.createdAt)}</div>
        </div>
        <div class="entry-actions">
          <button class="icon-btn edit">Изменить</button>
          <button class="icon-btn del">Удалить</button>
        </div>`;

      li.querySelector('.edit').addEventListener('click', () => openEditEntry(e));
      li.querySelector('.del').addEventListener('click', () => openDeleteEntry(e));
      list.appendChild(li);
    });
  }

  function openEditEntry(entry) {
    openModal({
      title: 'Изменить запись',
      body: `<label class="field"><span>Объём, мл</span>
             <input type="number" id="editAmount" min="1" max="100000" value="${entry.amountMl}"></label>
             <div class="entry-date">${fmtDateTime(entry.createdAt)}</div>`,
      onOk: () => {
        const val = Number($('#editAmount').value);
        if (!val || val < 1 || val > 100000) { toast('От 1 до 100000 мл'); return false; }
        const prev = totalToday();
        Store.updateEntry(user.id, entry.id, val);
        renderHistory();
        renderMain();
        checkGoalCelebration(prev);
        toast('Запись обновлена');
      },
    });
  }

  function openDeleteEntry(entry) {
    openModal({
      title: 'Удалить запись?',
      body: `<p style="margin:0 0 6px">${fmt(entry.amountMl)} мл — ${fmtDateTime(entry.createdAt)}</p>
             <p class="hint" style="margin:0">Действие необратимо.</p>`,
      okText: 'Удалить',
      danger: true,
      onOk: () => {
        Store.deleteEntry(user.id, entry.id);
        renderHistory();
        renderMain();
        toast('Запись удалена');
      },
    });
  }

  /* ================= НАСТРОЙКИ ================= */

  function toReminderMinutes(t) {
    const m = /^(\d{1,2}):(\d{2})$/.exec((t || '').trim());
    if (!m) return NaN;
    const h = Number(m[1]), min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return NaN;
    return h * 60 + min;
  }

  function fmtReminderTime(min) {
    const h = Math.floor(min / 60), m = min % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  function saveReminder(patch) {
    const current = Store.getReminderSettings(user.id);
    const next = { ...current, ...patch };

    const startM = toReminderMinutes(next.startTime);
    const endM = toReminderMinutes(next.endTime);
    const validWindow = !Number.isNaN(startM) && !Number.isNaN(endM) && endM > startM && endM - startM >= 30;
    const validInterval = Number.isInteger(next.intervalMinutes) && next.intervalMinutes >= 30 && next.intervalMinutes % 30 === 0;
    const validMessage = typeof next.message === 'string' && next.message.trim().length >= 1 && next.message.length <= 100;
    const validSkip = Number.isInteger(next.skipWindowMinutes) && next.skipWindowMinutes >= 0 && next.skipWindowMinutes <= 180 && next.skipWindowMinutes % 10 === 0;

    if (!validWindow) { renderReminders(); toast('Время окончания должно быть позже начала (минимум 30 минут)'); return false; }
    if (!validInterval) { renderReminders(); toast('Частота должна быть кратна 30 минутам'); return false; }
    if (!validMessage) { renderReminders(); toast('Текст уведомления должен быть от 1 до 100 символов'); return false; }
    if (!validSkip) { renderReminders(); toast('Задержка пропуска должна быть от 0 до 180 мин'); return false; }

    Store.updateReminderSettings(user.id, patch);
    renderReminders();
    return true;
  }

  function updateReminderPreview() {
    const r = Store.getReminderSettings(user.id);
    const el = $('#reminderPreview');
    const emptyText = 'Напоминания отключены';

    if (r.disabledForever || r.disabledToday || !r.enabled) {
      el.className = 'reminder-preview-text reminder-empty';
      el.textContent = emptyText;
      return;
    }
    const weekdays = r.disabledWeekdays || [];
    if (weekdays.length >= 7) {
      el.className = 'reminder-preview-text reminder-empty';
      el.textContent = 'Все дни недели отключены';
      return;
    }

    /* Доп. № 2, п. 4.7: цель на сегодня достигнута → напоминания не приходят до конца дня */
    if (goalReachedToday()) {
      el.className = 'reminder-preview-text reminder-empty';
      el.textContent = 'Цель на сегодня достигнута — напоминания не придут до конца дня';
      return;
    }

    const startM = toReminderMinutes(r.startTime);
    const endM = toReminderMinutes(r.endTime);
    const interval = Math.max(30, Math.round((r.intervalMinutes || 120) / 30) * 30);
    const times = [];
    for (let t = startM; t <= endM; t += interval) times.push(t);

    if (!times.length) {
      el.className = 'reminder-preview-text reminder-empty';
      el.textContent = 'Окно напоминаний слишком короткое';
      return;
    }

    const text = `Напоминания: ${times.map((m) => fmtReminderTime(m)).join(', ')} — ${times.length === 1 ? '1 раз в день' : `${times.length} раз в день`}`;
    el.className = 'reminder-preview-text';

    // ближайшее запланированное напоминание (сегодня, если день включён)
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const nowWd = (now.getDay() + 7) % 7 + 1; // JS: Вс=0 → наш формат Пн=1…Вс=7
    const weekdayEnabled = weekdays.indexOf(nowWd) === -1;
    let next = null;
    if (weekdayEnabled && nowMin >= startM && nowMin <= endM) {
      const t = Math.ceil((nowMin - startM) / interval) * interval + startM;
      next = t;
    }
    el.textContent = next != null ? `${text}. Ближайшее: ${fmtReminderTime(next)}` : text;
  }

  function renderReminders() {
    const r = Store.getReminderSettings(user.id);
    const masterSwitch = $('#reminderMasterSwitch');
    masterSwitch.setAttribute('aria-checked', String(!!r.enabled));
    masterSwitch.innerHTML = '<span class="switch-knob"></span>';
    $('#reminderInterval').value = String(r.intervalMinutes);
    $('#reminderMessage').value = r.message;
    $('#reminderStart').value = r.startTime;
    $('#reminderEnd').value = r.endTime;
    $('#reminderSkipRecent').checked = !!r.skipIfRecent;
    $('#reminderSkipWindow').value = String(r.skipWindowMinutes);
    $('#reminderDisabledToday').checked = !!r.disabledToday;
    $('#reminderDisabledForever').checked = !!r.disabledForever;

    const weekdays = r.disabledWeekdays || [];
    const row = $('#weekdayRow');
    row.innerHTML = '';
    const labels = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
    labels.forEach((label, i) => {
      const wd = i + 1;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'weekday-btn' + (weekdays.includes(wd) ? ' active' : '');
      btn.textContent = label;
      btn.addEventListener('click', () => {
        const s = Store.getReminderSettings(user.id);
        const arr = new Set(s.disabledWeekdays);
        if (arr.has(wd)) arr.delete(wd);
        else arr.add(wd);
        Store.updateReminderSettings(user.id, { disabledWeekdays: Array.from(arr).sort((a, b) => a - b) });
        renderReminders();
      });
      row.appendChild(btn);
    });

    // элементы заблокированы, только если выключен мастер-переключатель
    const lock = [
      ['reminderInterval', r.enabled],
      ['reminderStart', r.enabled],
      ['reminderEnd', r.enabled],
      ['reminderSkipRecent', r.enabled],
      ['reminderSkipWindow', r.enabled],
      ['reminderDisabledToday', r.enabled],
      ['reminderDisabledForever', r.enabled],
    ];
    lock.forEach(([id, enabled]) => {
      const el = document.getElementById(id);
      if (el) el.disabled = !enabled;
    });

    updateReminderPreview();
  }

  function renderSettings() {
    const settings = Store.getSettings(user.id);
    $('#widgetSettingInput').value = settings.widgetAmount;

    const grid = $('#quickSettingsGrid');
    grid.innerHTML = '';
    settings.quickButtons.forEach((amount) => {
      const btn = document.createElement('button');
      btn.className = 'quick-btn';
      btn.textContent = `${fmt(amount)} мл`;
      btn.title = 'Нажмите, чтобы удалить';
      btn.addEventListener('click', () => {
        if (settings.quickButtons.length <= 1) return toast('Должна остаться хотя бы одна кнопка');
        Store.updateSettings(user.id, {
          quickButtons: Store.getSettings(user.id).quickButtons.filter((a) => a !== amount),
        });
        renderSettings();
        toast('Кнопка удалена');
      });
      grid.appendChild(btn);
    });
    renderReminders();
    renderGoalSettings();
  }

  /* ================= ЦЕЛЬ (дополнение № 2): настройки ================= */

  function renderGoalSettings() {
    const g = Store.getGoalSettings(user.id);
    const sw = $('#goalMasterSwitch');
    sw.setAttribute('aria-checked', String(!!g.enabled));
    sw.innerHTML = '<span class="switch-knob"></span>';
    const input = $('#goalValueInput');
    input.value = String(g.dailyGoalMl);
    input.disabled = !g.enabled; // при выключенном переключателе поле неактивно, значение сохраняется
    updateReminderPreview();
  }

  $('#goalMasterSwitch').addEventListener('click', () => {
    const g = Store.getGoalSettings(user.id);
    const enabled = !g.enabled;
    Store.updateGoalSettings(user.id, { enabled });
    renderGoalSettings();
    renderMain();
    if (enabled) markGoalReachedIfPassed(); // порог уже пройден — без анимации
    toast(enabled ? 'Дневная цель включена' : 'Дневная цель выключена');
  });

  $('#goalValueInput').addEventListener('change', (e) => {
    const val = Number(e.target.value);
    if (!Number.isInteger(val) || val < 500 || val > 5000 || val % 100 !== 0) {
      toast('Цель: от 500 до 5000 мл, шаг 100');
      renderGoalSettings();
      return;
    }
    Store.updateGoalSettings(user.id, { dailyGoalMl: val });
    renderGoalSettings();
    renderMain();
    markGoalReachedIfPassed(); // новый порог уже пройден — состояние сразу «достигнуто», без анимации
    toast('Цель сохранена');
  });

  $('#widgetSettingForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const val = Number($('#widgetSettingInput').value);
    if (!val || val < 1 || val > 100000) return toast('От 1 до 100000 мл');
    Store.updateSettings(user.id, { widgetAmount: val });
    toast('Объём виджета сохранён');
  });

  $('#addQuickForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const val = Number($('#newQuickAmount').value);
    const current = Store.getSettings(user.id).quickButtons;
    if (!val || val < 1 || val > 100000) return toast('От 1 до 100000 мл');
    if (current.length >= 8) return toast('Максимум 8 кнопок');
    if (current.includes(val)) return toast('Такая кнопка уже есть');
    Store.updateSettings(user.id, { quickButtons: [...current, val] });
    $('#newQuickAmount').value = '';
    renderSettings();
    toast('Кнопка добавлена');
  });

  /* Напоминания (дополнение v1.1): обработчики настроек */
  $('#reminderMasterSwitch').addEventListener('click', () => {
    const s = Store.getReminderSettings(user.id);
    saveReminder({ enabled: !s.enabled });
  });
  $('#reminderInterval').addEventListener('change', (e) => saveReminder({ intervalMinutes: Number(e.target.value) }));
  $('#reminderMessage').addEventListener('change', (e) => saveReminder({ message: e.target.value }));
  $('#reminderStart').addEventListener('change', (e) => saveReminder({ startTime: e.target.value }));
  $('#reminderEnd').addEventListener('change', (e) => saveReminder({ endTime: e.target.value }));
  $('#reminderSkipRecent').addEventListener('change', (e) => saveReminder({ skipIfRecent: e.target.checked }));
  $('#reminderSkipWindow').addEventListener('change', (e) => saveReminder({ skipWindowMinutes: Number(e.target.value) }));
  $('#reminderDisabledToday').addEventListener('change', (e) => saveReminder({ disabledToday: e.target.checked }));
  $('#reminderDisabledForever').addEventListener('change', (e) => saveReminder({ disabledForever: e.target.checked }));

  /* ================= ПРОФИЛЬ ================= */

  function renderProfile() {
    const all = entries();
    $('#profileEmail').textContent = user.email;
    $('#profileEntries').textContent = fmt(all.length);
    $('#profileTotal').textContent = fmt(all.reduce((s, e) => s + e.amountMl, 0)) + ' мл';
  }

  $('#changeEmailBtn').addEventListener('click', () => {
    openModal({
      title: 'Смена email',
      body: `<p class="hint" style="margin:0 0 12px">Текущий email: <b>${user.email}</b></p>
             <label class="field"><span>Новый email</span>
               <input type="email" id="newEmailInput" placeholder="new@example.com"></label>
             <label class="field"><span>Пароль для подтверждения</span>
               <input type="password" id="emailConfirmPassword" placeholder="••••••••"></label>`,
      onOk: async () => {
        try {
          user = await Store.changeEmail(user.id, $('#newEmailInput').value, $('#emailConfirmPassword').value);
          renderProfile();
          toast('Email изменён');
        } catch (err) {
          toast(err.message);
          return false;
        }
      },
    });
  });

  $('#changePasswordBtn').addEventListener('click', () => {
    openModal({
      title: 'Смена пароля',
      body: `<label class="field"><span>Текущий пароль</span>
               <input type="password" id="currentPasswordInput" placeholder="••••••••"></label>
             <label class="field"><span>Новый пароль (от 6 символов)</span>
               <input type="password" id="newPasswordInput" placeholder="••••••••"></label>
             <label class="field"><span>Повторите новый пароль</span>
               <input type="password" id="newPasswordConfirm" placeholder="••••••••"></label>`,
      onOk: async () => {
        const current = $('#currentPasswordInput').value;
        const next = $('#newPasswordInput').value;
        if (next !== $('#newPasswordConfirm').value) {
          toast('Пароли не совпадают');
          return false;
        }
        try {
          await Store.changePassword(user.id, current, next);
          toast('Пароль изменён');
        } catch (err) {
          toast(err.message);
          return false;
        }
      },
    });
  });

  $('#logoutBtn').addEventListener('click', () => {
    Store.logout();
    user = null;
    $('#appView').classList.add('hidden');
    $('#authView').classList.remove('hidden');
    $('#loginForm').reset();
    toast('Вы вышли из аккаунта');
  });

  $('#deleteAccountBtn').addEventListener('click', () => {
    openModal({
      title: 'Удалить аккаунт?',
      body: `<p style="margin:0 0 6px">Все записи и настройки будут удалены безвозвратно.</p>
             <p class="hint" style="margin:0">Введите email для подтверждения: <b>${user.email}</b></p>
             <label class="field" style="margin-top:12px"><span>Email</span>
             <input type="email" id="confirmEmail" placeholder="you@example.com"></label>`,
      okText: 'Удалить навсегда',
      danger: true,
      onOk: () => {
        if ($('#confirmEmail').value.toLowerCase().trim() !== user.email) {
          toast('Email не совпадает');
          return false;
        }
        Store.deleteAccount(user.id);
        user = null;
        $('#appView').classList.add('hidden');
        $('#authView').classList.remove('hidden');
        $('#loginForm').reset();
        toast('Аккаунт удалён');
      },
    });
  });

  /* ================= СТАРТ ================= */

  function enterApp() {
    $('#authView').classList.add('hidden');
    $('#appView').classList.remove('hidden');
    $('#authMessage').classList.add('hidden');
    switchView('main');
  }

  user = Store.currentUser();
  if (user) enterApp();
  else $('#authView').classList.remove('hidden');
})();
