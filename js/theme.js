/* Light or dark, set before the first paint. The choice lives in design.settings, the one
   localStorage entry every site on areeb-ece.github.io shares, and only its `theme` field is
   ever written here. With nothing saved, the page follows the system, live. */
(function () {
  var KEY = "design.settings";
  var root = document.documentElement;
  var system = matchMedia("(prefers-color-scheme: dark)");
  // The named themes the sites used to share, by the color-scheme each one had.
  var SCHEME = {
    light: "light", ink: "light", sepia: "light", "solar-light": "light", rose: "light",
    dark: "dark", void: "dark", console: "dark", amber: "dark", arctic: "dark", ocean: "dark",
    forest: "dark", retro: "dark", "solar-dark": "dark", synthwave: "dark",
  };
  function read(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function shared() {
    try { var s = JSON.parse(read(KEY)); return s && typeof s === "object" && !Array.isArray(s) ? s : {}; } catch (e) { return {}; }
  }
  // "auto" (the old "Match system") and anything unknown follow the system.
  function saved() {
    var t = shared().theme;
    if (t === undefined) t = read("prayercalendar.theme"); // this page's own switch, from when the shared one didn't load
    return Object.prototype.hasOwnProperty.call(SCHEME, t) ? SCHEME[t] : "";
  }
  var chosen = saved();
  var listeners = [];
  function scheme() { return chosen || (system.matches ? "dark" : "light"); }
  function apply() {
    root.setAttribute("data-theme", scheme());
    listeners.forEach(function (f) { f(scheme()); });
  }
  apply();
  system.addEventListener("change", apply);
  addEventListener("storage", function (e) { if (e.key === KEY || e.key === null) { chosen = saved(); apply(); } });
  window.PrayerTheme = {
    scheme: scheme,
    onChange: function (f) { listeners.push(f); },
    set: function (t) {
      chosen = t;
      var s = shared();
      s.theme = t;
      try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* storage blocked: this visit only */ }
      apply();
    },
  };
})();
