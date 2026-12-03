/* =====================================================================
 * store.js — слой данных (хранилище + авторизация)
 * Модель повторяет ТЗ:
 *   users/{userId}  -> настройки (объём виджета, набор быстрых кнопок)
 *   waterEntries    -> { id, amountMl, createdAt }
 * В веб-версии роль Firebase Authentication / Firestore выполняет
 * localStorage с офлайн-работой (данные доступны без интернета).
 * ===================================================================== */

const Store = (() => {
  const K_USERS = 'wt_users';            // список аккаунтов
  const K_SESSION = 'wt_session';        // текущий вошедший userId
  const dataKey = (uid) => `wt_data_${uid}`; // настройки + записи пользователя

  const DEFAULT_SETTINGS = {
    widgetAmount: 200,
    quickButtons: [100, 200, 300, 500],
  };

  const DEFAULT_REMINDER_SETTINGS = {
    enabled: false,          // мастер-переключатель
    startTime: '09:00',      // "HH:MM"
    endTime: '21:00',        // "HH:MM"
    intervalMinutes: 120,    // кратно 30
    message: 'Пора выпить воды', // ≤ 100 символов
    skipIfRecent: true,      // пропускать, если недавно пил
    skipWindowMinutes: 30,  // N, 0–180, кратно 10
    disabledToday: false,    // отключить на сегодня
    disabledWeekdays: [],     // дни недели, в которых напоминания отключены (пусто — все включены)
    disabledForever: false,  // отключить навсегда
  };

  /* Дополнение № 2 «Дневная цель»: опциональна, по умолчанию выключена */
  const DEFAULT_GOAL_SETTINGS = {
    enabled: false,      // выключена по умолчанию («без давления»)
    dailyGoalMl: 2000,   // 500–5000, шаг 100
  };

  /* ---------- низкоуровневые операции ---------- */
  const read = (key, fallback) => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  };
  const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));

  const uid = () => 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const entryId = () => 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  /* ---------- хеширование пароля (SHA-256) ---------- */
  async function hash(password, salt) {
    const data = new TextEncoder().encode(`${salt}::${password}`);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  /* ---------- пользователи ---------- */
  function getUsers() {
    return read(K_USERS, []);
  }

  function saveUsers(users) {
    write(K_USERS, users);
  }

  function getUserByEmail(email) {
    return getUsers().find((u) => u.email === email.toLowerCase().trim()) || null;
  }

  async function register(email, password) {
    email = email.toLowerCase().trim();
    if (getUserByEmail(email)) throw new Error('Аккаунт с таким email уже существует');
    const user = {
      id: uid(),
      email,
      salt: Math.random().toString(36).slice(2),
      createdAt: new Date().toISOString(),
    };
    user.passwordHash = await hash(password, user.salt);
    saveUsers([...getUsers(), user]);
    write(dataKey(user.id), {
      settings: { ...DEFAULT_SETTINGS },
      entries: [],
      reminderSettings: { ...DEFAULT_REMINDER_SETTINGS },
      goalSettings: { ...DEFAULT_GOAL_SETTINGS },
    });
    write(K_SESSION, user.id);
    return user;
  }

  async function login(email, password) {
    email = email.toLowerCase().trim();
    const user = getUserByEmail(email);
    if (!user) throw new Error('Неверный email или пароль');
    const h = await hash(password, user.salt);
    if (h !== user.passwordHash) throw new Error('Неверный email или пароль');
    write(K_SESSION, user.id);
    return user;
  }

  function currentUser() {
    const id = read(K_SESSION, null);
    if (!id) return null;
    return getUsers().find((u) => u.id === id) || null;
  }

  function logout() {
    localStorage.removeItem(K_SESSION);
  }

  /* ---------- восстановление пароля ---------- */
  function createResetCode(email) {
    const user = getUserByEmail(email);
    if (!user) throw new Error('Аккаунт с таким email не найден');
    const code = String(Math.floor(100000 + Math.random() * 900000));
    user.resetCode = code;
    user.resetExpires = Date.now() + 15 * 60 * 1000;
    saveUsers(getUsers().map((u) => (u.id === user.id ? user : u)));
    return code; // в демо код показывается на экране
  }

  async function resetPassword(email, code, newPassword) {
    const user = getUserByEmail(email);
    if (!user) throw new Error('Аккаунт не найден');
    if (!user.resetCode || user.resetCode !== code.trim()) throw new Error('Неверный код восстановления');
    if (Date.now() > user.resetExpires) throw new Error('Срок действия кода истёк, запросите новый');
    user.passwordHash = await hash(newPassword, user.salt);
    delete user.resetCode;
    delete user.resetExpires;
    saveUsers(getUsers().map((u) => (u.id === user.id ? user : u)));
  }

  /* ---------- смена email и пароля ---------- */
  async function changeEmail(userId, newEmail, password) {
    const user = getUsers().find((u) => u.id === userId);
    if (!user) throw new Error('Аккаунт не найден');
    const h = await hash(password, user.salt);
    if (h !== user.passwordHash) throw new Error('Неверный пароль');

    const email = newEmail.toLowerCase().trim();
    if (email === user.email) throw new Error('Это уже текущий email');
    if (getUserByEmail(email)) throw new Error('Аккаунт с таким email уже существует');

    user.email = email;
    saveUsers(getUsers().map((u) => (u.id === userId ? user : u)));
    return user;
  }

  async function changePassword(userId, currentPassword, newPassword) {
    const user = getUsers().find((u) => u.id === userId);
    if (!user) throw new Error('Аккаунт не найден');
    const h = await hash(currentPassword, user.salt);
    if (h !== user.passwordHash) throw new Error('Неверный текущий пароль');
    if (newPassword.length < 6) throw new Error('Новый пароль должен содержать минимум 6 символов');

    user.passwordHash = await hash(newPassword, user.salt);
    delete user.resetCode;
    delete user.resetExpires;
    saveUsers(getUsers().map((u) => (u.id === userId ? user : u)));
    return user;
  }

  /* ---------- данные пользователя (настройки + записи) ---------- */
  function loadData(userId) {
    const data = read(dataKey(userId), null);
    if (data && data.settings && Array.isArray(data.entries)) {
      return {
        settings: data.settings,
        entries: data.entries,
        reminderSettings: data.reminderSettings || { ...DEFAULT_REMINDER_SETTINGS },
        goalSettings: data.goalSettings || { ...DEFAULT_GOAL_SETTINGS },
      };
    }
    const fresh = {
      settings: { ...DEFAULT_SETTINGS },
      entries: [],
      reminderSettings: { ...DEFAULT_REMINDER_SETTINGS },
      goalSettings: { ...DEFAULT_GOAL_SETTINGS },
    };
    write(dataKey(userId), fresh);
    return fresh;
  }

  function saveData(userId, data) {
    write(dataKey(userId), data);
  }

  function getSettings(userId) {
    return loadData(userId).settings;
  }

  function updateSettings(userId, patch) {
    const data = loadData(userId);
    data.settings = { ...data.settings, ...patch };
    saveData(userId, data);
    return data.settings;
  }

  function getReminderSettings(userId) {
    return loadData(userId).reminderSettings;
  }

  function updateReminderSettings(userId, patch) {
    const data = loadData(userId);
    data.reminderSettings = { ...data.reminderSettings, ...patch };
    saveData(userId, data);
    return data.reminderSettings;
  }

  function getGoalSettings(userId) {
    return loadData(userId).goalSettings;
  }

  function updateGoalSettings(userId, patch) {
    const data = loadData(userId);
    data.goalSettings = { ...data.goalSettings, ...patch };
    saveData(userId, data);
    return data.goalSettings;
  }

  function getEntries(userId) {
    return loadData(userId).entries;
  }

  function addEntry(userId, amountMl) {
    const data = loadData(userId);
    const entry = {
      id: entryId(),
      amountMl: Math.round(amountMl),
      createdAt: new Date().toISOString(),
    };
    data.entries.push(entry);
    saveData(userId, data);
    return entry;
  }

  function updateEntry(userId, id, amountMl) {
    const data = loadData(userId);
    const e = data.entries.find((x) => x.id === id);
    if (!e) throw new Error('Запись не найдена');
    e.amountMl = Math.round(amountMl);
    saveData(userId, data);
    return e;
  }

  function deleteEntry(userId, id) {
    const data = loadData(userId);
    data.entries = data.entries.filter((x) => x.id !== id);
    saveData(userId, data);
  }

  function deleteAccount(userId) {
    saveUsers(getUsers().filter((u) => u.id !== userId));
    localStorage.removeItem(dataKey(userId));
    localStorage.removeItem(K_SESSION);
  }

  return {
    register, login, logout, currentUser,
    createResetCode, resetPassword,
    changeEmail, changePassword,
    getSettings, updateSettings,
    getReminderSettings, updateReminderSettings,
    getGoalSettings, updateGoalSettings,
    getEntries, addEntry, updateEntry, deleteEntry,
    deleteAccount,
  };
})();
