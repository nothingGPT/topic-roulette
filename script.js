(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const LEVELS = {
    easy: { label: 'Easy', preparation: 300, speech: 60 },
    medium: { label: 'Medium', preparation: 600, speech: 120 },
    hard: { label: 'Hard', preparation: 900, speech: 180 }
  };
  const CATEGORY_NAMES = {
    biology: 'Биология', economics: 'Экономика', everyday: 'Повседневность',
    history: 'История', mathematics: 'Математика', philosophy: 'Философия',
    psychology: 'Психология', science: 'Наука', society: 'Общество',
    space: 'Космос', technology: 'Технологии', chess: 'Шахматы'
  };
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const state = {
    topics: [], stage: 0, category: 'all', difficulty: 'easy',
    selected: null, previousTitle: null, spinning: false, loaded: false,
    sound: readPreference('tr-sound') === 'true'
  };
  const timer = { total: 0, remaining: 0, deadline: 0, running: false, interval: null, phase: 'preparation' };
  let audioContext;
  let spinFrame = null;
  const activeSounds = new Set();

  function readPreference(key) {
    try { return localStorage.getItem(key); } catch (_) { return null; }
  }

  function savePreference(key, value) {
    try { localStorage.setItem(key, value); } catch (_) { /* Preferences are optional. */ }
  }

  function formatTime(seconds) {
    const safeSeconds = Math.max(0, Math.ceil(seconds));
    return `${String(Math.floor(safeSeconds / 60)).padStart(2, '0')}:${String(safeSeconds % 60).padStart(2, '0')}`;
  }

  function randomItem(items) {
    return items[Math.floor(Math.random() * items.length)];
  }

  function categoryName(value) {
    return value === 'all' ? 'Все категории' : Object.hasOwn(CATEGORY_NAMES, value) ? CATEGORY_NAMES[value] : value;
  }

  function matchingTopics() {
    return state.topics.filter((topic) =>
      (state.category === 'all' || topic.category === state.category) &&
      (state.difficulty === 'random' || topic.difficulty === state.difficulty)
    );
  }

  function chooseTopic(pool) {
    // Exclude the last title before resolving a random level, so a singleton
    // level cannot cause an immediate repeat when other levels have alternatives.
    const alternatives = pool.filter((topic) => topic.title !== state.previousTitle);
    const candidates = alternatives.length ? alternatives : pool;
    if (state.difficulty !== 'random') return randomItem(candidates);
    const availableLevels = [...new Set(candidates.map((topic) => topic.difficulty))];
    const level = randomItem(availableLevels);
    return randomItem(candidates.filter((topic) => topic.difficulty === level));
  }

  function loadTopics() {
    state.loaded = false;
    $('load-error').hidden = true;
    $('retry-load').disabled = true;
    $('available-topics').textContent = 'Загружаем темы…';
    updateAvailability();
    try {
      const data = window.TOPIC_ROULETTE_TOPICS;
      const records = Array.isArray(data) ? data : data?.topics;
      if (!Array.isArray(records)) throw new Error('Invalid topics format');
      const hasStatuses = records.some((topic) => topic && Object.hasOwn(topic, 'status'));
      const seenIds = new Set();
      const seenTitles = new Set();
      state.topics = records.filter((topic) => topic &&
        typeof topic.id === 'string' && topic.id.trim() &&
        typeof topic.title === 'string' && topic.title.trim() &&
        typeof topic.category === 'string' && topic.category.trim() &&
        Object.hasOwn(LEVELS, topic.difficulty) &&
        (!hasStatuses || String(topic.status).toUpperCase() === 'READY')
      ).filter((topic) => {
        const title = topic.title.normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
        const id = topic.id.trim();
        if (seenIds.has(id) || seenTitles.has(title)) return false;
        seenIds.add(id);
        seenTitles.add(title);
        return true;
      });
      if (!state.topics.length) throw new Error('No ready topics');
      const categories = [...new Set(state.topics.map((topic) => topic.category))]
        .sort((a, b) => categoryName(a).localeCompare(categoryName(b), 'ru'));
      $('category').replaceChildren(new Option('Все категории', 'all'), ...categories.map((category) => new Option(categoryName(category), category)));
      if (!categories.includes(state.category)) state.category = 'all';
      $('category').value = state.category;
      state.loaded = true;
      updateFilters();
    } catch (_) {
      $('available-topics').textContent = 'База тем недоступна';
      $('reel-empty').textContent = 'Не удалось загрузить темы';
      $('reel-empty').hidden = false;
      $('error-message').textContent = 'Не удалось открыть список тем. Обновите страницу. Если ошибка повторится, попробуйте позже.';
      $('load-error').hidden = false;
    } finally {
      $('retry-load').disabled = false;
      updateAvailability();
    }
  }

  function updateAvailability() {
    const pool = matchingTopics();
    const unavailable = !state.loaded || !pool.length || state.spinning;
    $('launch').disabled = unavailable;
    $('quick-pick').disabled = unavailable;
    $('respin').disabled = unavailable;
    $('category').disabled = !state.loaded || state.spinning;
    document.querySelectorAll('input[name="difficulty"]').forEach((input) => { input.disabled = !state.loaded || state.spinning; });
    $('change-settings').disabled = state.spinning;
    $('to-preparation').disabled = state.spinning || !state.selected;
  }

  function updateFilters() {
    const level = LEVELS[state.difficulty];
    $('prep-duration').textContent = level ? formatTime(level.preparation) : '05–15';
    $('speech-duration').textContent = level ? formatTime(level.speech) : '01–03';
    $('prep-duration').setAttribute('aria-label', level ? `${level.preparation / 60} минут` : 'От 5 до 15 минут');
    $('speech-duration').setAttribute('aria-label', level ? `${level.speech / 60} ${level.speech === 60 ? 'минута' : 'минуты'}` : 'От 1 до 3 минут');
    const pool = matchingTopics();
    if (state.loaded) {
      $('available-topics').textContent = pool.length ? `Доступно тем: ${pool.length}` : 'По этим фильтрам нет тем';
      $('roulette-state').textContent = pool.length ? 'ГОТОВНОСТЬ К ЗАПУСКУ' : 'ИЗМЕНИТЕ ПАРАМЕТРЫ';
      if (pool.length) renderPreview(pool);
      else {
        $('reel-track').replaceChildren();
        $('reel-empty').textContent = 'Тем пока нет. Попробуйте другую категорию или сложность.';
        $('reel-empty').hidden = false;
      }
    }
    updateAvailability();
  }

  function renderPreview(pool) {
    const preview = [...pool];
    for (let index = 0; index < Math.min(5, preview.length); index++) {
      const other = index + Math.floor(Math.random() * (preview.length - index));
      [preview[index], preview[other]] = [preview[other], preview[index]];
    }
    preview.length = Math.min(5, preview.length);
    const rows = Array.from({ length: 5 }, (_, index) => preview[index % preview.length]);
    renderRows(rows);
    $('reel-track').style.transform = 'translate3d(0,-184px,0)';
    $('reel-empty').hidden = true;
  }

  function renderRows(topics) {
    const fragment = document.createDocumentFragment();
    topics.forEach((topic) => {
      const row = document.createElement('div');
      row.className = 'reel-row';
      row.textContent = topic.title;
      fragment.append(row);
    });
    $('reel-track').replaceChildren(fragment);
  }

  function updateSteps(stage) {
    document.querySelectorAll('.steps li').forEach((step, index) => {
      step.classList.toggle('active', index === Math.min(stage, 3));
      step.classList.toggle('completed', index < stage);
      if (index === Math.min(stage, 3)) step.setAttribute('aria-current', 'step');
      else step.removeAttribute('aria-current');
    });
  }

  function showStage(stage) {
    state.stage = stage;
    updateSteps(stage);
    $('setup-form').hidden = stage !== 0;
    $('session-summary').hidden = stage === 0;
    $('roulette-screen').hidden = stage > 1;
    $('timer-screen').hidden = stage !== 2 && stage !== 3;
    $('finish-screen').hidden = stage !== 4;
    $('panel-label').textContent = stage === 0 ? 'ПАРАМЕТРЫ СЕССИИ' : 'ВАША СЕССИЯ';
    $('change-settings').hidden = stage === 4;
    if (state.selected && stage > 0) {
      const level = LEVELS[state.selected.difficulty];
      $('summary-category').textContent = categoryName(state.selected.category);
      $('summary-difficulty').textContent = level.label;
      $('summary-prep').textContent = formatTime(level.preparation);
      $('summary-speech').textContent = formatTime(level.speech);
    }
    const hints = {
      1: 'Можно крутить сколько угодно. Выберите тему, которая откликается.',
      2: 'Наметьте начало, главную мысль и финал. Время запускаете вы.',
      3: 'Не стремитесь к идеалу. Просто начните говорить и найдите свой ритм.',
      4: 'Практика складывается из маленьких шагов. Этот — уже сделан.'
    };
    $('session-hint').textContent = hints[stage] || '';
  }

  function focusElement(element) {
    element.setAttribute('tabindex', '-1');
    element.focus({ preventScroll: true });
    const bounds = $('workspace').getBoundingClientRect();
    if (bounds.top < 0 || bounds.top > window.innerHeight - 180) {
      $('workspace').scrollIntoView({ behavior: reducedMotion.matches ? 'instant' : 'smooth', block: 'start' });
    }
  }

  function spin(quick = false) {
    if (state.spinning || !state.loaded || state.stage > 1) return;
    const pool = matchingTopics();
    if (!pool.length) return;
    const selected = chooseTopic(pool);
    state.selected = selected;
    state.previousTitle = selected.title;
    state.spinning = true;
    showStage(1);
    $('roulette-title').textContent = 'Случай уже в деле.';
    $('roulette-state').textContent = 'ВЫБИРАЕМ ТЕМУ';
    $('roulette-note').textContent = 'Одна из этих тем станет вашей.';
    $('result-actions').hidden = true;
    $('selected-topic').hidden = true;
    $('reel-empty').hidden = true;
    $('roulette-machine').classList.remove('is-selected');
    $('roulette-machine').classList.add('is-spinning');
    $('roulette-machine').setAttribute('aria-busy', 'true');
    updateAvailability();
    ensureAudio();
    if (quick || reducedMotion.matches) {
      completeSpin();
      return;
    }

    const reelPool = pool.filter((topic) => topic.difficulty === selected.difficulty);
    const stopIndex = 36;
    const sequence = [];
    for (let index = 0; index < stopIndex + 3; index++) {
      const otherTitles = reelPool.filter((topic) => topic.title !== sequence[index - 1]?.title);
      sequence.push(index === stopIndex ? selected : randomItem(otherTitles.length ? otherTitles : reelPool));
    }
    renderRows(sequence);
    const startTime = performance.now();
    const duration = 3800;
    let lastRow = -1;
    let lastTick = 0;
    function frame(now) {
      const t = Math.min(1, (now - startTime) / duration);
      // Integral of t(1-t)^3: a short acceleration and a long soft landing.
      const eased = 10 * t ** 2 - 20 * t ** 3 + 15 * t ** 4 - 4 * t ** 5;
      const position = eased * stopIndex;
      $('reel-track').style.transform = `translate3d(0,${-position * 92}px,0)`;
      const row = Math.floor(position);
      if (row !== lastRow && now - lastTick > 65) {
        playTone(190 + t * 90, .018, .018);
        lastTick = now;
      }
      lastRow = row;
      if (t < 1) spinFrame = requestAnimationFrame(frame);
      else completeSpin();
    }
    spinFrame = requestAnimationFrame(frame);
  }

  function completeSpin() {
    spinFrame = null;
    state.spinning = false;
    $('selected-topic').textContent = state.selected.title;
    $('selected-topic').hidden = false;
    $('roulette-machine').classList.remove('is-spinning');
    $('roulette-machine').classList.add('is-selected');
    $('roulette-machine').setAttribute('aria-busy', 'false');
    $('roulette-title').textContent = 'Ваша тема. Ваш взгляд.';
    $('roulette-state').textContent = 'ТЕМА ВЫБРАНА';
    $('roulette-note').textContent = 'Есть тема. Теперь найдите свои слова.';
    $('result-actions').hidden = false;
    updateAvailability();
    playTone(440, .12, .035);
    playTone(660, .2, .025, .1);
    focusElement($('roulette-title'));
  }

  function stopTimer() {
    clearInterval(timer.interval);
    timer.interval = null;
    timer.running = false;
  }

  function enterTimer(phase) {
    if (!state.selected || state.spinning) return;
    stopTimer();
    timer.phase = phase;
    timer.total = LEVELS[state.selected.difficulty][phase] * 1000;
    timer.remaining = timer.total;
    showStage(phase === 'preparation' ? 2 : 3);
    const preparing = phase === 'preparation';
    $('timer-heading').textContent = preparing ? 'Соберите мысли.' : 'Время вашего голоса.';
    $('timer-phase').textContent = preparing ? 'ПОДГОТОВКА' : 'ВЫСТУПЛЕНИЕ';
    $('timer-topic').textContent = state.selected.title;
    $('timer-next').textContent = preparing ? 'К выступлению' : 'Завершить выступление';
    $('timer-tip').textContent = preparing ? 'Найдите главную мысль. Начните с неё.' : 'Дышите. Делайте паузы. Говорите по-своему.';
    resetTimer();
    focusElement($('timer-heading'));
  }

  function renderTimer() {
    const remainingSeconds = Math.ceil(timer.remaining / 1000);
    const display = formatTime(remainingSeconds);
    if ($('timer-digits').textContent !== display) {
      $('timer-digits').textContent = display;
    }
    $('timer-digits').setAttribute('aria-label', `Осталось ${Math.floor(remainingSeconds / 60)} мин. ${remainingSeconds % 60} сек.`);
    const progress = timer.total ? 1 - timer.remaining / timer.total : 0;
    $('orbit-progress').style.strokeDashoffset = String(progress * 766.5486);
  }

  function tickTimer() {
    if (!timer.running) return;
    timer.remaining = Math.max(0, timer.deadline - Date.now());
    renderTimer();
    if (timer.remaining === 0) {
      stopTimer();
      $('timer-dial').classList.add('expired');
      $('timer-status').textContent = 'ВРЕМЯ ВЫШЛО';
      $('timer-toggle').textContent = 'Завершено';
      $('timer-toggle').disabled = true;
      $('timer-notice').textContent = timer.phase === 'preparation'
        ? 'Время подготовки вышло. Переходите к выступлению, когда будете готовы.'
        : 'Время выступления вышло. Нажмите «Завершить выступление», когда закончите.';
      playTone(523, .22, .04);
      playTone(659, .22, .04, .23);
      playTone(784, .35, .04, .46);
    }
  }

  function toggleTimer() {
    if (timer.remaining <= 0 || (state.stage !== 2 && state.stage !== 3)) return;
    ensureAudio();
    if (timer.running) {
      tickTimer();
      if (!timer.running) return;
      stopTimer();
      $('timer-toggle').textContent = 'Продолжить';
      $('timer-status').textContent = 'ПАУЗА';
      $('timer-notice').textContent = 'Таймер на паузе. Продолжайте в своём ритме.';
    } else {
      timer.deadline = Date.now() + timer.remaining;
      timer.running = true;
      $('timer-toggle').textContent = 'Пауза';
      $('timer-status').textContent = timer.phase === 'preparation' ? 'ВРЕМЯ СОБРАТЬСЯ' : 'ВАС СЛЫШНО';
      $('timer-notice').textContent = 'Таймер идёт. Вы сами решаете, когда перейти дальше.';
      timer.interval = setInterval(tickTimer, 200);
      tickTimer();
    }
  }

  function resetTimer() {
    stopTimer();
    timer.remaining = timer.total;
    $('timer-dial').classList.remove('expired');
    $('timer-toggle').disabled = false;
    $('timer-toggle').textContent = 'Старт';
    $('timer-status').textContent = 'ГОТОВЫ НАЧАТЬ?';
    $('timer-notice').textContent = 'Нажмите «Старт», когда будете готовы.';
    renderTimer();
  }

  function finishSession() {
    stopTimer();
    showStage(4);
    $('finish-topic').textContent = state.selected.title;
    focusElement($('finish-heading'));
  }

  function newSession() {
    if (state.spinning) return;
    stopTimer();
    state.selected = null;
    showStage(0);
    $('roulette-machine').classList.remove('is-selected');
    $('selected-topic').hidden = true;
    $('result-actions').hidden = true;
    $('roulette-title').textContent = 'Доверьтесь случаю.';
    $('roulette-note').textContent = 'Лучшая тема — та, которой вы не ожидали.';
    updateFilters();
    $('category').focus({ preventScroll: true });
    $('workspace').scrollIntoView({ behavior: reducedMotion.matches ? 'instant' : 'smooth', block: 'start' });
  }

  function ensureAudio() {
    if (!state.sound) return;
    try {
      const AudioClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioClass) return;
      if (!audioContext) audioContext = new AudioClass();
      if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
    } catch (_) { /* Audio support is optional; the visual notifications remain. */ }
  }

  function playTone(frequency, duration, volume, delay = 0) {
    if (!state.sound || !audioContext || audioContext.state !== 'running') return;
    try {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const start = audioContext.currentTime + delay;
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(volume, start + .006);
      gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(start);
      oscillator.stop(start + duration + .01);
      const sound = { oscillator, gain };
      activeSounds.add(sound);
      oscillator.onended = () => {
        activeSounds.delete(sound);
        oscillator.disconnect();
        gain.disconnect();
      };
    } catch (_) { /* Do not interrupt the session if a device loses audio. */ }
  }

  function stopSounds() {
    activeSounds.forEach(({ oscillator, gain }) => {
      try { oscillator.stop(); } catch (_) { /* It may have ended already. */ }
      oscillator.disconnect();
      gain.disconnect();
    });
    activeSounds.clear();
  }

  function updateSoundButton() {
    $('sound-toggle').setAttribute('aria-pressed', String(state.sound));
    const label = state.sound ? 'Выключить звук' : 'Включить звук';
    $('sound-toggle').setAttribute('aria-label', label);
    $('sound-toggle').title = label;
  }

  function updateThemeButton() {
    const light = document.documentElement.dataset.theme === 'light';
    $('theme-toggle').setAttribute('aria-pressed', String(light));
    const label = light ? 'Включить тёмную тему' : 'Включить светлую тему';
    $('theme-toggle').setAttribute('aria-label', label);
    $('theme-toggle').title = label;
    document.querySelector('meta[name="theme-color"]').content = light ? '#F4EDE0' : '#0D0D0F';
  }

  $('setup-form').addEventListener('submit', (event) => { event.preventDefault(); spin(); });
  $('category').addEventListener('change', (event) => { state.category = event.target.value; updateFilters(); });
  document.querySelectorAll('input[name="difficulty"]').forEach((input) => {
    input.addEventListener('change', () => { if (input.checked) { state.difficulty = input.value; updateFilters(); } });
  });
  $('quick-pick').addEventListener('click', () => spin(true));
  $('respin').addEventListener('click', () => spin());
  $('to-preparation').addEventListener('click', () => enterTimer('preparation'));
  $('timer-toggle').addEventListener('click', toggleTimer);
  $('timer-reset').addEventListener('click', resetTimer);
  $('timer-next').addEventListener('click', () => { if (state.stage === 2) enterTimer('speech'); else if (state.stage === 3) finishSession(); });
  $('new-session').addEventListener('click', newSession);
  $('change-settings').addEventListener('click', newSession);
  $('retry-load').addEventListener('click', () => location.reload());
  $('sound-toggle').addEventListener('click', () => {
    state.sound = !state.sound;
    if (!state.sound) stopSounds();
    savePreference('tr-sound', String(state.sound));
    updateSoundButton();
    ensureAudio();
    playTone(440, .1, .025);
  });
  $('theme-toggle').addEventListener('click', () => {
    const theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    savePreference('tr-theme', theme);
    updateThemeButton();
  });
  reducedMotion.addEventListener?.('change', (event) => {
    if (event.matches && state.spinning) {
      if (spinFrame !== null) cancelAnimationFrame(spinFrame);
      completeSpin();
    }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tickTimer(); });
  window.addEventListener('pagehide', () => {
    tickTimer();
    stopTimer();
    stopSounds();
    if (spinFrame !== null) cancelAnimationFrame(spinFrame);
  });
  window.addEventListener('pageshow', (event) => {
    // A page restored from the back/forward cache must never retain disabled controls.
    if (event.persisted && state.spinning) completeSpin();
    if (event.persisted && timer.remaining > 0 && (state.stage === 2 || state.stage === 3)) {
      const unstarted = timer.remaining === timer.total;
      $('timer-toggle').textContent = unstarted ? 'Старт' : 'Продолжить';
      $('timer-status').textContent = unstarted ? 'ГОТОВЫ НАЧАТЬ?' : 'ПАУЗА';
      $('timer-notice').textContent = unstarted ? 'Нажмите «Старт», когда будете готовы.' : 'Таймер на паузе. Продолжайте, когда будете готовы.';
    }
  });

  updateThemeButton();
  updateSoundButton();
  loadTopics();
})();
