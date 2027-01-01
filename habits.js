(function (root) {
  "use strict";

  var state = {
    client: null,
    userId: "",
    habits: [],
    logs: [],
    onPushToQ2: null,
    onToast: null,
    onHabitComplete: null,
    loading: false,
    pending: Object.create(null)
  };

  function getLocalDateString(date) {
    var value = date || new Date();
    return value.getFullYear() + "-" +
      String(value.getMonth() + 1).padStart(2, "0") + "-" +
      String(value.getDate()).padStart(2, "0");
  }

  function addDays(dateString, amount) {
    var parts = dateString.split("-").map(Number);
    var date = new Date(parts[0], parts[1] - 1, parts[2], 12);
    date.setDate(date.getDate() + amount);
    return getLocalDateString(date);
  }

  function isWeekday(dateString) {
    var parts = dateString.split("-").map(Number);
    var weekday = new Date(parts[0], parts[1] - 1, parts[2], 12).getDay();
    return weekday > 0 && weekday < 6;
  }

  function currentStreak(habit, today, logs) {
    var dates = Object.create(null);
    (logs || state.logs).forEach(function (log) {
      if (log.habit_id === habit.id) dates[log.completed_date] = true;
    });
    var frequency = habit.frequency === "weekdays" ? "weekdays" : "daily";
    var date = today || getLocalDateString();
    if (!dates[date]) date = addDays(date, -1);
    while (frequency === "weekdays" && !isWeekday(date)) date = addDays(date, -1);
    var streak = 0;
    while (dates[date]) {
      streak++;
      date = addDays(date, -1);
      while (frequency === "weekdays" && !isWeekday(date)) date = addDays(date, -1);
    }
    return streak;
  }

  function dueToday(habit, today) {
    var date = today || getLocalDateString();
    return (habit.frequency !== "weekdays" || isWeekday(date));
  }

  function toast(message) {
    if (typeof state.onToast === "function") state.onToast(message);
  }

  function friendlyHabitError(error, fallback) {
    if (root.TaskMatrixDB && typeof root.TaskMatrixDB.friendlyError === "function") {
      return root.TaskMatrixDB.friendlyError(error, fallback);
    }
    if (error && error.message && typeof console !== "undefined" && console.warn) {
      console.warn("[TaskMatrixHabits]", error.message);
    }
    return fallback || "Something went wrong. Please try again.";
  }

  function pillContainer() {
    return document.getElementById("habits-pills");
  }

  function setLogsForHabit(habitId, date, completed) {
    state.logs = state.logs.filter(function (log) {
      return !(log.habit_id === habitId && log.completed_date === date);
    });
    if (completed) state.logs.push({ habit_id: habitId, user_id: state.userId, completed_date: date });
  }

  function toggleHabit(habit, completed) {
    var date = getLocalDateString();
    var key = habit.id + "|" + date;
    if (state.pending[key]) return;
    var previous = state.logs.some(function (log) {
      return log.habit_id === habit.id && log.completed_date === date;
    });
    if (previous === completed) return;
    var uid = state.userId;
    state.pending[key] = true;
    if (completed) {
      state.justDoneKey = key;
      setTimeout(function () { if (state.justDoneKey === key) state.justDoneKey = ""; }, 650);
    }
    setLogsForHabit(habit.id, date, completed);
    render();

    var request = completed
      ? state.client.from("habit_logs").upsert({
        habit_id: habit.id,
        user_id: state.userId,
        completed_date: date
      }, { onConflict: "habit_id,completed_date" })
      : state.client.from("habit_logs").delete()
        .eq("user_id", state.userId)
        .eq("habit_id", habit.id)
        .eq("completed_date", date);

    Promise.resolve(request).then(function (result) {
      if (result && result.error) throw result.error;
      if (state.userId !== uid) return;
      delete state.pending[key];
      render();
      if (completed && typeof state.onHabitComplete === "function") {
        try {
          var stats = getStats();
          state.onHabitComplete({
            habit: habit,
            streak: currentStreak(habit, date, state.logs),
            completedToday: stats.completedToday,
            dueToday: stats.dueToday
          });
        } catch (cbErr) {}
      }
    }).catch(function (error) {
      if (state.userId !== uid) return;
      delete state.pending[key];
      setLogsForHabit(habit.id, date, previous);
      render();
      toast(friendlyHabitError(error, "Could not save habit check-in. Please try again."));
    });
  }

  function renderStrip() {
    var box = pillContainer();
    if (!box) return;
    box.innerHTML = "";
    var today = getLocalDateString();
    var habits = state.habits.filter(function (habit) {
      return !habit.archived && dueToday(habit, today);
    });
    var subEl = document.querySelector("#habits-strip .habits-strip-head p");
    if (state.loading) {
      box.appendChild(node("span", "habits-empty", "Loading habits…"));
      return;
    }
    if (!habits.length) {
      if (subEl) subEl.textContent = "Small steps, done consistently.";
      var empWrap = node("div", "habits-empty-row");
      empWrap.appendChild(node("span", "habits-empty", "No habits due today yet."));
      var addBtn = node("button", "habits-empty-btn", "Add a habit");
      addBtn.type = "button";
      addBtn.addEventListener("click", function () {
        openView();
        showHabitForm(null);
      });
      empWrap.appendChild(addBtn);
      box.appendChild(empWrap);
      return;
    }
    var doneCount = 0;
    habits.forEach(function (habit) {
      var isDone = state.logs.some(function (log) {
        return log.habit_id === habit.id && log.completed_date === today;
      });
      if (isDone) doneCount++;
      var pill = node("label", "habit-pill" + (isDone ? " is-done" : "") + (state.justDoneKey === habit.id + "|" + today ? " just-done" : ""));
      pill.style.setProperty("--habit-color", safeColor(habit.category_color));
      var checkbox = node("input");
      checkbox.type = "checkbox";
      checkbox.checked = isDone;
      checkbox.disabled = !!state.pending[habit.id + "|" + today];
      checkbox.setAttribute("aria-label", "Mark " + habit.title + (isDone ? " incomplete" : " complete"));
      checkbox.addEventListener("change", function () {
        toggleHabit(habit, checkbox.checked);
      });
      pill.appendChild(checkbox);
      pill.appendChild(node("span", "", habit.title));
      var streakCount = currentStreak(habit);
      if (streakCount > 0) pill.appendChild(node("em", "habit-pill-streak", streakCount + "d"));
      box.appendChild(pill);
    });
    if (subEl) {
      subEl.textContent = doneCount === habits.length
        ? "All " + habits.length + " done today. Nice work."
        : doneCount + " of " + habits.length + " done today.";
    }
  }

  function node(tag, className, text) {
    var element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function safeColor(value) {
    return /^#[0-9a-f]{6}$/i.test(value || "") ? value : "#3b82f6";
  }

  function load() {
    if (!state.client || !state.userId) return Promise.resolve();
    var uid = state.userId;
    state.loading = true;
    renderStrip();
    var today = getLocalDateString();
    var startDate = addDays(today, -89);
    return Promise.all([
      state.client.from("habits").select("id,user_id,title,frequency,category_color,archived,created_at")
        .eq("user_id", uid).order("created_at", { ascending: true }),
      state.client.from("habit_logs").select("habit_id,user_id,completed_date")
        .eq("user_id", uid).gte("completed_date", startDate)
        .order("completed_date", { ascending: false })
    ]).then(function (results) {
      if (state.userId !== uid) return;
      results.forEach(function (result) {
        if (result.error) throw result.error;
      });
      state.habits = results[0].data || [];
      state.logs = results[1].data || [];
      state.loading = false;
      render();
    }).catch(function (error) {
      if (state.userId !== uid) return;
      state.loading = false;
      renderStrip();
      toast(friendlyHabitError(error, "Habits are temporarily unavailable. Please try again later."));
    });
  }

  var lastFocusEl = null;
  var closeTimer = null;
  var COLLAPSE_KEY = "task-matrix-habits-collapsed-v1";

  function openView() {
    var modal = document.getElementById("habits-full");
    if (!modal) return;
    if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
    lastFocusEl = document.activeElement;
    modal.classList.remove("is-closing");
    modal.hidden = false;
    renderView();
    document.body.style.overflow = "hidden";
    if (root.TaskMatrixMotion && root.TaskMatrixMotion.showBackdrop) {
      root.TaskMatrixMotion.showBackdrop();
    }
    requestAnimationFrame(function () {
      if (!modal.classList.contains("is-closing")) modal.classList.add("is-open");
    });
    var backBtn = modal.querySelector(".back");
    if (backBtn) backBtn.focus();
  }

  function closeView() {
    var modal = document.getElementById("habits-full");
    if (!modal || modal.hidden) return;
    if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
    var wait = (root.TaskMatrixMotion && root.TaskMatrixMotion.fluidDelay) ? root.TaskMatrixMotion.fluidDelay() : 0;
    modal.classList.remove("is-open");
    modal.classList.add("is-closing");
    if (root.TaskMatrixMotion && root.TaskMatrixMotion.hideBackdrop) {
      root.TaskMatrixMotion.hideBackdrop(false);
    }
    var finish = function () {
      closeTimer = null;
      modal.hidden = true;
      modal.classList.remove("is-closing");
      modal.innerHTML = "";
      if (!document.querySelector(".full:not([hidden])")) document.body.style.overflow = "";
      if (lastFocusEl && typeof lastFocusEl.focus === "function") {
        try { lastFocusEl.focus(); } catch (e) {}
      }
      lastFocusEl = null;
    };
    if (!wait) finish();
    else closeTimer = setTimeout(finish, wait);
  }

  function isOpen() {
    var modal = document.getElementById("habits-full");
    return !!(modal && !modal.hidden);
  }

  function addFormField(form, labelText, input) {
    var label = node("label", "habit-form-field");
    label.appendChild(node("span", "", labelText));
    label.appendChild(input);
    form.appendChild(label);
  }

  function showHabitForm(habit) {
    var modal = document.getElementById("habits-full");
    var form = node("form", "habit-form");
    form.appendChild(node("h3", "", habit ? "Edit habit" : "Create a habit"));

    var title = node("input");
    title.type = "text";
    title.maxLength = 100;
    title.required = true;
    title.value = habit ? habit.title : "";
    title.placeholder = "e.g. Read for 10 minutes";
    addFormField(form, "Habit name", title);

    var frequency = node("select");
    [["daily", "Every day"], ["weekdays", "Weekdays"]].forEach(function (option) {
      var item = node("option", "", option[1]);
      item.value = option[0];
      item.selected = (habit ? habit.frequency : "daily") === option[0];
      frequency.appendChild(item);
    });
    addFormField(form, "Schedule", frequency);

    var color = node("input");
    color.type = "color";
    color.value = safeColor(habit && habit.category_color);
    addFormField(form, "Color", color);

    var actions = node("div", "habit-form-actions");
    var save = node("button", "habit-primary", habit ? "Save changes" : "Create habit");
    save.type = "submit";
    var cancel = node("button", "habit-secondary", "Cancel");
    cancel.type = "button";
    cancel.addEventListener("click", renderView);
    actions.appendChild(save);
    actions.appendChild(cancel);
    form.appendChild(actions);

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (!title.value.trim()) {
        toast("Enter a habit name first");
        title.focus();
        return;
      }
      save.disabled = true;
      var uid = state.userId;
      var values = {
        title: title.value.trim(),
        frequency: frequency.value,
        category_color: color.value
      };
      var request = habit
        ? state.client.from("habits").update(values).eq("id", habit.id).eq("user_id", state.userId).select().single()
        : state.client.from("habits").insert(Object.assign({ user_id: state.userId, archived: false }, values)).select().single();
      Promise.resolve(request).then(function (result) {
        if (state.userId !== uid) return;
        if (result.error) throw result.error;
        var savedHabit = result.data;
        var index = state.habits.findIndex(function (item) { return item.id === savedHabit.id; });
        if (index >= 0) state.habits[index] = savedHabit;
        else state.habits.push(savedHabit);
        render();
        toast(habit ? "Habit updated" : "Habit created");
      }).catch(function (error) {
        if (state.userId !== uid) return;
        save.disabled = false;
        toast(friendlyHabitError(error, "Could not save habit. Please try again."));
      });
    });

    modal.replaceChildren(modalHeader(), form);
    modal.hidden = false;
    document.body.style.overflow = "hidden";
    title.focus();
  }

  function modalHeader() {
    var head = node("div", "habits-modal-head");
    var back = node("button", "back", "← Back");
    back.type = "button";
    back.addEventListener("click", closeView);
    head.appendChild(back);
    return head;
  }

  function archiveHabit(habit, archived) {
    var uid = state.userId;
    state.client.from("habits").update({ archived: archived })
      .eq("id", habit.id).eq("user_id", uid).select().single()
      .then(function (result) {
        if (state.userId !== uid) return;
        if (result.error) throw result.error;
        var index = state.habits.findIndex(function (item) { return item.id === habit.id; });
        if (index >= 0) state.habits[index] = result.data;
        render();
        toast(archived ? "Habit archived" : "Habit restored");
      }).catch(function (error) {
        if (state.userId !== uid) return;
        toast(friendlyHabitError(error, "Could not update habit. Please try again."));
      });
  }

  function renderView() {
    var modal = document.getElementById("habits-full");
    if (!modal) return;
    modal.innerHTML = "";
    modal.appendChild(modalHeader());
    var title = node("h2", "", "Full Habits View");
    title.id = "habits-modal-title";
    modal.appendChild(title);
    modal.appendChild(node("p", "habits-view-sub", "Track the last 30 days and see your current streak."));

    var top = node("div", "habits-view-actions");
    var create = node("button", "habit-primary", "+ Create habit");
    create.type = "button";
    create.addEventListener("click", function () { showHabitForm(null); });
    var refresh = node("button", "habit-secondary", "Refresh");
    refresh.type = "button";
    refresh.addEventListener("click", load);
    top.appendChild(create);
    top.appendChild(refresh);
    modal.appendChild(top);

    var habits = state.habits.slice().sort(function (a, b) {
      return Number(a.archived) - Number(b.archived) || a.title.localeCompare(b.title);
    });
    var list = node("div", "habits-list");
    if (!habits.length) {
      var emptyCard = node("div", "empty-state");
      emptyCard.appendChild(node("p", "", "No habits yet. Start with one small daily routine."));
      var emptyBtn = node("button", "habit-primary", "+ Create habit");
      emptyBtn.type = "button";
      emptyBtn.addEventListener("click", function () { showHabitForm(null); });
      emptyCard.appendChild(emptyBtn);
      list.appendChild(emptyCard);
    }
    habits.forEach(function (habit) {
      list.appendChild(renderHabitCard(habit));
    });
    modal.appendChild(list);
  }

  function renderHabitCard(habit) {
    var card = node("article", "habit-card" + (habit.archived ? " is-archived" : ""));
    card.style.setProperty("--habit-color", safeColor(habit.category_color));
    var head = node("div", "habit-card-head");
    var info = node("div", "habit-card-info");
    info.appendChild(node("h3", "", habit.title));
    info.appendChild(node("span", "habit-meta", habit.frequency === "weekdays" ? "Weekdays" : "Every day"));
    head.appendChild(info);
    var streak = currentStreak(habit);
    head.appendChild(node("span", "habit-streak", streak >= 90 ? "🔥 90+ day streak" : "🔥 " + streak + " day" + (streak === 1 ? "" : "s")));
    card.appendChild(head);

    var grid = node("div", "habit-history");
    grid.setAttribute("role", "img");
    grid.setAttribute("aria-label", "Completion history for " + habit.title + " over the last 30 days");
    var today = getLocalDateString();
    var doneDates = Object.create(null);
    state.logs.forEach(function (log) {
      if (log.habit_id === habit.id) doneDates[log.completed_date] = true;
    });
    for (var offset = 29; offset >= 0; offset--) {
      var date = addDays(today, -offset);
      var complete = !!doneDates[date];
      var cell = node("span", "habit-history-day" + (complete ? " is-complete" : ""));
      cell.title = date + (complete ? " · completed" : " · not completed");
      cell.setAttribute("aria-hidden", "true");
      grid.appendChild(cell);
    }
    card.appendChild(grid);

    var actions = node("div", "habit-card-actions");
    if (!habit.archived && dueToday(habit, today)) {
      var checked = !!doneDates[today];
      var pending = !!state.pending[habit.id + "|" + today];
      var check = node("button", "habit-secondary", checked ? "Completed today" : "Mark today done");
      check.type = "button";
      check.disabled = checked || pending;
      check.addEventListener("click", function () {
        toggleHabit(habit, true);
      });
      actions.appendChild(check);
    }
    if (!habit.archived && typeof state.onPushToQ2 === "function") {
      var push = node("button", "habit-secondary", "↗ Push to Q2");
      push.type = "button";
      push.setAttribute("aria-label", "Add " + habit.title + " to quadrant 2 for today");
      push.addEventListener("click", function () { state.onPushToQ2(habit); });
      actions.appendChild(push);
    }
    var edit = node("button", "habit-secondary", "Edit");
    edit.type = "button";
    edit.addEventListener("click", function () { showHabitForm(habit); });
    actions.appendChild(edit);
    var archive = node("button", "habit-secondary", habit.archived ? "Restore" : "Archive");
    archive.type = "button";
    archive.addEventListener("click", function () { archiveHabit(habit, !habit.archived); });
    actions.appendChild(archive);
    card.appendChild(actions);
    return card;
  }

  function render() {
    renderStrip();
    var modal = document.getElementById("habits-full");
    if (modal && !modal.hidden) renderView();
  }

  function init(options) {
    var opts = options || {};
    if (!root.TaskMatrixDB || !root.TaskMatrixDB.getClient()) {
      toast("Habits need an authenticated Supabase session.");
      return Promise.resolve();
    }
    var userId = opts.user && opts.user.id ? opts.user.id : "";
    if (state.userId !== userId) {
      state.habits = [];
      state.logs = [];
      state.pending = Object.create(null);
    }
    state.client = root.TaskMatrixDB.getClient();
    state.userId = userId;
    state.onPushToQ2 = opts.onPushToQ2 || null;
    state.onToast = opts.onToast || null;
    state.onHabitComplete = opts.onHabitComplete || null;
    var open = document.getElementById("habits-open");
    if (open && !open.dataset.bound) {
      open.dataset.bound = "true";
      open.addEventListener("click", openView);
    }
    function setCollapsed(collapsed) {
      var strip = document.getElementById("habits-strip");
      var btn = document.getElementById("habits-collapse");
      if (btn) {
        btn.setAttribute("aria-expanded", collapsed ? "false" : "true");
        btn.setAttribute("aria-label", collapsed ? "Expand Today's Habits" : "Collapse Today's Habits");
        btn.textContent = collapsed ? "⌄" : "⌃";
      }
      if (strip) strip.classList.toggle("is-collapsed", collapsed);
    }
    var collapse = document.getElementById("habits-collapse");
    try {
      setCollapsed(localStorage.getItem(COLLAPSE_KEY) === "1");
    } catch (e) {}
    if (collapse && !collapse.dataset.bound) {
      collapse.dataset.bound = "true";
      collapse.addEventListener("click", function () {
        var nextCollapsed = collapse.getAttribute("aria-expanded") !== "false";
        setCollapsed(nextCollapsed);
        try { localStorage.setItem(COLLAPSE_KEY, nextCollapsed ? "1" : "0"); } catch (e) {}
      });
    }
    return load();
  }

  function getStats() {
    var today = getLocalDateString();
    var totalHabits = state.habits.length;
    var dueCount = 0;
    var completedToday = 0;
    var bestStreak = 0;
    state.habits.forEach(function (habit) {
      if (dueToday(habit, today)) {
        dueCount++;
        var done = state.logs.some(function (log) {
          return log.habit_id === habit.id && log.completed_date === today;
        });
        if (done) completedToday++;
      }
      var st = currentStreak(habit, today, state.logs);
      if (st > bestStreak) bestStreak = st;
    });
    return {
      totalHabits: totalHabits,
      dueToday: dueCount,
      completedToday: completedToday,
      bestStreak: bestStreak
    };
  }

  function reset() {
    state.client = null;
    state.userId = "";
    state.habits = [];
    state.logs = [];
    state.pending = Object.create(null);
    state.onPushToQ2 = null;
    state.onHabitComplete = null;
    state.loading = false;
    if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
    lastFocusEl = null;
    var modal = document.getElementById("habits-full");
    if (modal) {
      modal.hidden = true;
      modal.classList.remove("is-open", "is-closing");
      modal.innerHTML = "";
    }
    if (root.TaskMatrixMotion && root.TaskMatrixMotion.hideBackdrop) {
      root.TaskMatrixMotion.hideBackdrop(false);
    }
    if (typeof document !== "undefined" && document.body) {
      document.body.style.overflow = "";
    }
    var pills = pillContainer();
    if (pills) pills.innerHTML = "";
  }

  var api = {
    init: init,
    reset: reset,
    isOpen: isOpen,
    closeView: closeView,
    getLocalDateString: getLocalDateString,
    currentStreak: currentStreak,
    getStats: getStats
  };
  root.TaskMatrixHabits = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
