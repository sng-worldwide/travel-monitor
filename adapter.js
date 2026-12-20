/* Travel Monitor: Supabase bridge.
   The app was written against a small storage interface (window.claude.use("db" | "user" | "sample")).
   This file provides that interface on top of Supabase: sign-in, one private table of documents per
   person (protected by row-level security), live updates, and the read-documents Edge Function for
   Claude. The app code itself doesn't change. */
(function () {
  "use strict";
  var cfg = window.TM_CONFIG || {};
  var ALLOWED = { trips: 1, inbox: 1, profile: 1 };
  var IMG_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k];
      else if (k === "class") n.className = attrs[k];
      else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), attrs[k]);
      else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function onReady(fn) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn); else fn(); }

  var configured = !!(cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase && /^https:\/\//.test(cfg.supabaseUrl) && cfg.supabaseAnonKey.indexOf("YOUR_") !== 0);
  if (!configured) {
    document.documentElement.classList.remove("tm-locked");
    onReady(function () {
      var b = document.getElementById("banner");
      if (b) { b.textContent = "Setup needed: add your Supabase project URL and anon key to config.js. Until then, trips you add last only until you close the page."; b.hidden = false; }
    });
    window.claude = { use: function () { return Promise.resolve(null); } };
    return;
  }

  /* "Stay signed in": when ticked the sign-in is kept in localStorage and survives closing the browser;
     when not, it lives in sessionStorage and ends when the tab or browser is closed. */
  function remember() { try { return localStorage.getItem("tm-remember") !== "0"; } catch (e) { return true; } }
  function setRemember(on) { try { localStorage.setItem("tm-remember", on ? "1" : "0"); } catch (e) {} }
  var authStore = {
    getItem: function (k) {
      try { var v = sessionStorage.getItem(k); if (v != null) return v; return remember() ? localStorage.getItem(k) : null; } catch (e) { return null; }
    },
    setItem: function (k, v) {
      try { if (remember()) { localStorage.setItem(k, v); sessionStorage.removeItem(k); } else { sessionStorage.setItem(k, v); localStorage.removeItem(k); } } catch (e) {}
    },
    removeItem: function (k) { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (e) {} }
  };
  var client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "implicit", storage: authStore }
  });
  var session = null, resolveSession;
  var sessionReady = new Promise(function (res) { resolveSession = res; });

  /* ---------- sign-in portal ----------
     The page starts locked (class tm-locked on <html> hides the app) and only unlocks after a
     successful sign-in, so nothing of the monitor shows behind the portal. */
  var portal = null, recovering = false;
  function lock(on) { document.documentElement.classList.toggle("tm-locked", !!on); }
  function friendly(err, mode) {
    var m = String((err && err.message) || ""), c = String((err && err.code) || "");
    if (/rate|security purposes|too many/i.test(m) || /rate_limit/.test(c)) return "Too many attempts. Wait a minute and try again.";
    if (/approved list|database error|saving new user|unexpected_failure/i.test(m + " " + c)) return "That email isn't on the approved list. Ask the person who shared WORLDVIEW with you to add it.";
    if (/already registered|already exists|user_already_exists/i.test(m + " " + c)) return "There's already an account for this email. Sign in instead, or reset your passcode.";
    if (/not confirmed|email_not_confirmed/i.test(m + " " + c)) return "Confirm your email first using the message Supabase sent you, then sign in.";
    if (/invalid login|invalid_credentials|invalid grant/i.test(m + " " + c)) return "User ID or passcode is incorrect.";
    if (/weak|password should|weak_password/i.test(m + " " + c)) return "Choose a stronger passcode: at least 8 characters, mixing letters and numbers.";
    if (/signups? not allowed|signup_disabled/i.test(m + " " + c)) return "Account creation is switched off in Supabase. Turn on \u201cAllow new users to sign up\u201d.";
    if (/fetch|network|failed to/i.test(m)) return "Couldn't reach the server. Check your connection and try again.";
    return (mode === "up" ? "Couldn't create the account: " : "Couldn't sign in: ") + (m || "unknown error");
  }
  function showPortal(view) {
    onReady(function () {
      lock(true);
      if (portal) portal.remove();
      view = view || "in";
      var isUp = view === "up", isReset = view === "reset", isNew = view === "newpass", isIn = !isUp && !isReset && !isNew;
      var email = el("input", { type: "email", id: "tm-email", autocomplete: "email", placeholder: isIn ? "user ID" : "you@example.com", "aria-label": "User ID" });
      var pass = el("input", { type: "password", id: "tm-pass", placeholder: isIn ? "passcode" : "", "aria-label": isNew ? "New passcode" : "Passcode", autocomplete: isUp || isNew ? "new-password" : "current-password", minlength: "8" });
      var pass2 = el("input", { type: "password", id: "tm-pass2", autocomplete: "new-password", minlength: "8" });
      var show = el("label", { class: "check small" }, [el("input", { type: "checkbox", onchange: function (e) { pass.type = pass2.type = e.target.checked ? "text" : "password"; } }), document.createTextNode("Show passcode")]);
      var msg = el("p", { class: "small tm-msg", role: "status", "aria-live": "polite" });
      var go = el("button", { class: "btn primary", type: "submit", text: isUp ? "Create account" : isReset ? "Email me a reset link" : isNew ? "Save new passcode" : "Authenticate" });
      var say = function (t, bad) { msg.textContent = t; msg.style.color = bad ? "var(--bad)" : ""; };
      var link = function (label, v) { return el("button", { class: "tm-link", type: "button", text: label, onclick: function () { showPortal(v); } }); };
      var fields = [];
      if (!isNew) fields.push(el("div", { class: "field" }, [el("label", { for: "tm-email", text: isIn ? "Sign in to monitor the situation" : "User ID" }), email]));
      if (!isReset) fields.push(el("div", { class: "field" }, isIn ? [pass] : [el("label", { for: "tm-pass", text: isNew ? "New passcode" : "Passcode" }), pass]));
      if (isUp || isNew) fields.push(el("div", { class: "field" }, [el("label", { for: "tm-pass2", text: "Repeat passcode" }), pass2]));
      if (!isReset) fields.push(show);
      var stay = el("input", { type: "checkbox", id: "tm-stay" }); stay.checked = remember();
      if (!isReset && !isNew) fields.push(el("label", { class: "check small", for: "tm-stay" }, [stay, document.createTextNode("Stay signed in on this device")]));
      var form = el("form", { class: "tm-card", novalidate: "" }, [
        el("div", { style: isIn ? "margin-bottom:12px" : "" }, [(function () {
          /* banner image; if it can't load, show the word WORLDVIEW instead */
          var fallback = function () { var h = el("h1", { class: "tm-title", text: "WORLDVIEW" }); if (img.parentNode) img.parentNode.replaceChild(h, img); };
          var img = el("img", { class: "tm-banner", alt: "WORLDVIEW", onerror: fallback, src: "worldview-banner.png?v=1" });
          return img;
        })()]),
        isIn ? null : el("h2", { text: isUp ? "Create your account" : isReset ? "Reset your passcode" : "Choose a new passcode" }),
        isIn ? null : el("p", { class: "small muted", style: "margin:0", text: isUp ? "Accounts are by invitation: use the email address that was approved for you. Your trips are private to your account."
          : isReset ? "Enter your user ID (your email) and we'll send a link to set a new passcode."
          : isNew ? "Enter a new passcode for your account." : "Sign in to monitor the situation." })
      ].concat(fields).concat([msg, el("div", { class: "tm-row" }, [go]),
        el("div", { class: "tm-alt small" }, isUp ? [document.createTextNode("Already have an account? "), link("Sign in", "in")]
          : isReset ? [link("Back to sign in", "in")]
          : isNew ? [] : [link("Enrol", "up"), document.createTextNode(" \u00b7 "), link("Forgot passcode?", "reset")])
      ]));
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var em = email.value.trim(), pw = pass.value;
        if (!isNew && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { say("Enter a valid email address.", true); email.focus(); return; }
        if (!isReset && (isUp || isNew) && pw.length < 8) { say("Use at least 8 characters for your passcode.", true); pass.focus(); return; }
        if (!isReset && !isUp && !isNew && !pw) { say("Enter your passcode.", true); pass.focus(); return; }
        if ((isUp || isNew) && pw !== pass2.value) { say("The two passcodes don't match.", true); pass2.focus(); return; }
        go.disabled = true; say(isUp ? "Creating your account\u2026" : isReset ? "Sending\u2026" : isNew ? "Saving\u2026" : "Signing in\u2026");
        if (!isReset && !isNew) setRemember(stay.checked);
        var p = isUp ? client.auth.signUp({ email: em, password: pw, options: { emailRedirectTo: location.origin + location.pathname } })
          : isReset ? client.auth.resetPasswordForEmail(em, { redirectTo: location.origin + location.pathname })
          : isNew ? client.auth.updateUser({ password: pw })
          : client.auth.signInWithPassword({ email: em, password: pw });
        p.then(function (r) {
          go.disabled = false;
          if (r.error) { say(friendly(r.error, isUp ? "up" : "in"), true); return; }
          if (isReset) { say("If that email has an account, a reset link is on its way. Open it on this device."); return; }
          if (isNew) { recovering = false; say("Passcode saved."); unlockWith(r.data && r.data.user ? session : session); return; }
          if (isUp && !(r.data && r.data.session)) {
            /* the project still asks new users to confirm their email */
            if (r.data && r.data.user && Array.isArray(r.data.user.identities) && r.data.user.identities.length === 0) { say("There's already an account for this email. Sign in instead, or reset your passcode.", true); return; }
            say("Account created. Check your inbox to confirm your email, then sign in."); return;
          }
          /* signed in: onAuthStateChange unlocks the page */
        }, function (err) { go.disabled = false; say(friendly(err, isUp ? "up" : "in"), true); });
      });
      portal = el("div", { id: "tm-portal", role: "dialog", "aria-modal": "true", "aria-labelledby": "tm-portal-h" }, [form]);
      (form.querySelector("h2") || form.querySelector("h1") || form.querySelector(".tm-banner")).id = "tm-portal-h";
      document.body.appendChild(portal);
      setTimeout(function () { (isNew ? pass : email).focus(); });
    });
  }
  function hidePortal() { if (portal) { portal.remove(); portal = null; } }
  function unlockWith(s) {
    if (!s || recovering) return;
    session = s; hidePortal(); lock(false); addAccountButton(); resolveSession(s);
  }
  function addAccountButton() {
    onReady(function () {
      /* centred at the very bottom of the Trip Log, under "How the tracker counts"; other tabs don't show it */
      var host = document.getElementById("view-tracker"); if (!host || document.getElementById("tm-account")) return;
      var who = session && session.user && session.user.email ? session.user.email : "";
      var box = el("div", { id: "tm-account", style: "display:flex;flex-direction:column;align-items:center;gap:6px;padding:20px 0 8px;font-size:13px;color:var(--muted);text-align:center" }, [
        el("span", { text: who ? "Signed in as " + who : "Signed in" }),
        el("button", { class: "btn ghost sm", type: "button", text: "Sign out", onclick: function () { lock(true); client.auth.signOut().then(function () { location.reload(); }, function () { location.reload(); }); } })
      ]);
      host.appendChild(box);
    });
  }

  lock(true);
  var resolved = false;
  var _resolve = resolveSession; resolveSession = function (v) { if (resolved) return; resolved = true; _resolve(v); };
  client.auth.onAuthStateChange(function (event, s) {
    if (event === "PASSWORD_RECOVERY") { recovering = true; if (s) session = s; showPortal("newpass"); return; }
    if (s) session = s;
    if ((event === "SIGNED_IN" || event === "INITIAL_SESSION") && s && !recovering) unlockWith(s);
    if (event === "SIGNED_OUT") { session = null; if (resolved) location.reload(); }
  });
  client.auth.getSession().then(function (r) {
    if (recovering) return;
    if (r.data && r.data.session) unlockWith(r.data.session);
    else showPortal(/type=recovery/.test(location.hash) ? "newpass" : "in");
  }, function () { showPortal("in"); });
  function uid() { if (!session || !session.user) throw new Error("not signed in"); return session.user.id; }

  /* ---------- documents ---------- */
  var cache = {}, subs = {}, loading = {}, rt = null, rtTimers = {};
  function collName(path) {
    var parts = String(path).split("/").filter(Boolean), c = parts[parts.length - 1];
    if (!ALLOWED[c]) throw new Error("Unknown collection " + c);
    return c;
  }
  function load(coll) {
    if (loading[coll]) return loading[coll];
    loading[coll] = client.from("docs").select("id,data").eq("collection", coll).limit(5000).then(function (r) {
      loading[coll] = null;
      if (r.error) throw r.error;
      var m = {}; (r.data || []).forEach(function (row) { m[row.id] = row.data; });
      cache[coll] = m; return m;
    }, function (e) { loading[coll] = null; throw e; });
    return loading[coll];
  }
  /* many writes in a row (a restore) redraw the page once, not once per trip */
  var emitTimers = {};
  function emit(coll) { if (emitTimers[coll]) return; emitTimers[coll] = setTimeout(function () { emitTimers[coll] = 0; emitNow(coll); }, 30); }
  function emitNow(coll) {
    var m = cache[coll] || {};
    var snap = { docs: Object.keys(m).map(function (id) { var d = m[id]; return { id: id, data: function () { return JSON.parse(JSON.stringify(d)); } }; }) };
    (subs[coll] || []).forEach(function (s) { try { s.cb(snap); } catch (e) { console.error(e); } });
  }
  function refresh(coll) {
    clearTimeout(rtTimers[coll]);
    rtTimers[coll] = setTimeout(function () { load(coll).then(function () { emit(coll); }, function (e) { console.warn("refresh failed", e); }); }, 250);
  }
  function realtime() {
    if (rt) return;
    try {
      rt = client.channel("docs-" + uid())
        .on("postgres_changes", { event: "*", schema: "public", table: "docs", filter: "user_id=eq." + uid() }, function (p) {
          var c = (p.new && p.new.collection) || (p.old && p.old.collection); if (ALLOWED[c]) refresh(c);
        })
        .subscribe();
    } catch (e) { console.warn("live updates unavailable", e); }
  }
  /* refresh when the tab comes back, in case live updates dropped while it was hidden */
  document.addEventListener("visibilitychange", function () { if (!document.hidden && session) Object.keys(subs).forEach(refresh); });

  function newId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }
  function collection(path) {
    var coll = collName(path);
    var api = {
      limit: function () { return api; },
      onSnapshot: function (cb, onErr) {
        var entry = { cb: cb }; (subs[coll] = subs[coll] || []).push(entry);
        load(coll).then(function () { emit(coll); realtime(); }, function (e) { if (onErr) onErr(e); });
        return function () { subs[coll] = (subs[coll] || []).filter(function (x) { return x !== entry; }); };
      },
      doc: function (id) {
        id = String(id);
        return {
          set: function (data) {
            var m = cache[coll] = cache[coll] || {}, had = Object.prototype.hasOwnProperty.call(m, id), prev = m[id];
            m[id] = JSON.parse(JSON.stringify(data)); emit(coll);
            return client.from("docs").upsert({ user_id: uid(), collection: coll, id: id, data: data }, { onConflict: "user_id,collection,id" }).then(function (r) {
              if (r.error) { if (had) m[id] = prev; else delete m[id]; emit(coll); throw r.error; }
            });
          },
          delete: function () {
            var m = cache[coll] = cache[coll] || {}, had = Object.prototype.hasOwnProperty.call(m, id), prev = m[id];
            delete m[id]; emit(coll);
            return client.from("docs").delete().match({ collection: coll, id: id }).then(function (r) {
              if (r.error) { if (had) m[id] = prev; emit(coll); throw r.error; }
            });
          }
        };
      },
      add: function (data) { var id = newId(); return api.doc(id).set(data).then(function () { return { id: id }; }); }
    };
    return api;
  }
  var dbNS = { collection: collection };
  var userNS = {
    id: function () { return Promise.resolve(uid()); },
    me: function () { return Promise.resolve(uid()); },
    can: function () { return Promise.resolve(true); },
    canEdit: function () { return true; },
    isOwner: function () { return true; }
  };

  /* ---------- Claude, through the read-documents Edge Function ---------- */
  var fnUrl = cfg.supabaseUrl.replace(/\/+$/, "") + "/functions/v1/read-documents";
  function freshToken() { return client.auth.getSession().then(function (r) { return r.data && r.data.session ? r.data.session.access_token : null; }); }
  function callFn(body, signal) {
    return freshToken().then(function (tok) {
      if (!tok) throw { code: "session_expired" };
      return fetch(fnUrl, { method: "POST", signal: signal, headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok, apikey: cfg.supabaseAnonKey }, body: JSON.stringify(body) });
    });
  }
  /* large photos are scaled down and re-encoded so they fit the model's image limits */
  function imageToPart(blob) {
    return new Promise(function (res, rej) {
      var type = IMG_TYPES.indexOf(blob.type) >= 0 ? blob.type : "image/jpeg";
      var small = blob.size <= 3.5 * 1024 * 1024 && IMG_TYPES.indexOf(blob.type) >= 0;
      var url = URL.createObjectURL(blob), img = new Image();
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight, max = 2000;
        if (small && Math.max(w, h) <= max) { URL.revokeObjectURL(url); readB64(blob).then(function (d) { res({ media_type: type, data: d }); }, rej); return; }
        var k = Math.min(1, max / Math.max(w, h)), c = document.createElement("canvas");
        c.width = Math.round(w * k); c.height = Math.round(h * k);
        var ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { if (!b) return rej({ code: "image_rejected" }); readB64(b).then(function (d) { res({ media_type: "image/jpeg", data: d }); }, rej); }, "image/jpeg", 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); rej({ code: "image_rejected" }); };
      img.src = url;
    });
  }
  function readB64(blob) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () { var s = String(fr.result); res(s.slice(s.indexOf(",") + 1)); };
      fr.onerror = function () { rej({ code: "image_rejected" }); };
      fr.readAsDataURL(blob);
    });
  }
  function codeFor(status, body) {
    if (body && body.code) return body.code;
    if (status === 401) return "session_expired";
    if (status === 429) return "rate_limited";
    if (status === 413) return "prompt_too_large";
    if (status === 422) return "invalid_json";
    if (status === 404 || status === 503) return "not_granted";
    return "error";
  }
  var sampleChecked = null;
  function makeSample() {
    var fn = function (input, opts) { return fn.json(input, opts).then(function (v) { return { text: JSON.stringify(v), truncated: false }; }); };
    fn.limits = function () { return Promise.resolve({ maxPromptBytes: 400000, images: { maxCount: 5, maxInputBytes: 20 * 1024 * 1024, mediaTypes: IMG_TYPES } }); };
    fn.json = function (prompt, opts) {
      opts = opts || {};
      if (opts.signal && opts.signal.aborted) return Promise.reject({ code: "cancelled" });
      if (typeof prompt !== "string") prompt = JSON.stringify(prompt);
      if (prompt.length > 400000) return Promise.reject({ code: "prompt_too_large" });
      return Promise.all((opts.images || []).slice(0, 5).map(imageToPart)).then(function (images) {
        return callFn({ prompt: prompt, images: images }, opts.signal);
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (body) {
          if (!r.ok) throw { code: codeFor(r.status, body) };
          return body.result;
        });
      }, function (e) {
        if (e && e.name === "AbortError") throw { code: "cancelled" };
        if (e && e.code) throw e;
        throw { code: "error" };
      });
    };
    return fn;
  }
  function getSample() {
    if (sampleChecked) return sampleChecked;
    sampleChecked = sessionReady.then(function (s) {
      if (!s || cfg.readDocuments === false) return null;
      return callFn({ ping: true }).then(function (r) { return r.ok ? makeSample() : null; }, function () { return null; });
    });
    return sampleChecked;
  }

  window.TM_NO_IMPORT_MSG = "Reading documents isn't set up on this site yet (it needs the read-documents function and a Claude API key). You can still add stays by hand on the Schengen Wheel tab.";
  window.claude = {
    use: function (name) {
      if (name === "db") return sessionReady.then(function (s) { return s ? dbNS : null; });
      if (name === "user") return sessionReady.then(function (s) { return s ? userNS : null; });
      if (name === "sample") return getSample();
      return Promise.resolve(null);
    }
  };
})();
