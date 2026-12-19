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
    onReady(function () {
      var b = document.getElementById("banner");
      if (b) { b.textContent = "Setup needed: add your Supabase project URL and anon key to config.js. Until then, trips you add last only until you close the page."; b.hidden = false; }
    });
    window.claude = { use: function () { return Promise.resolve(null); } };
    return;
  }

  var client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "implicit" }
  });
  var session = null, guest = false, resolveSession;
  var sessionReady = new Promise(function (res) { resolveSession = res; });

  /* ---------- sign-in ---------- */
  var overlay = null;
  function showSignIn() {
    onReady(function () {
      if (overlay) return;
      var email = el("input", { type: "email", id: "tm-email", autocomplete: "email", required: "", placeholder: "you@example.com" });
      var msg = el("p", { class: "small", role: "status", style: "margin:0;min-height:1.4em" });
      var send = el("button", { class: "btn primary", type: "submit", text: "Email me a sign-in link" });
      var form = el("form", { class: "pform", novalidate: "" }, [
        el("h2", { text: "Sign in to Travel Monitor" }),
        cfg.inviteOnly !== false ? el("p", { class: "small", style: "margin:0", text: "Travel Monitor is invite-only: sign in with an email address on the approved list. New accounts are created on first sign-in." }) : null,
        el("p", { class: "small muted", style: "margin:0", text: "Your trips are saved to your account and only you can see them. We'll email you a link; no password needed." }),
        el("div", { class: "field" }, [el("label", { for: "tm-email", text: "Email" }), email]),
        msg,
        el("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, [
          send,
          cfg.googleSignIn ? el("button", { class: "btn", type: "button", text: "Continue with Google", onclick: function () {
            client.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname } });
          } }) : null,
          cfg.allowGuest === false ? null : el("button", { class: "btn ghost", type: "button", text: "Try it without saving", onclick: function () {
            guest = true; window.TM_LOCAL_MSG = "You're trying Travel Monitor without signing in, so trips you add last only until you close the page. Reload to sign in."; hideSignIn(); resolveSession(null);
          } })
        ])
      ]);
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var v = email.value.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { msg.textContent = "Enter a valid email address."; msg.style.color = "var(--bad)"; email.focus(); return; }
        send.disabled = true; msg.style.color = ""; msg.textContent = "Sending…";
        /* the approved list is enforced in the database: an email not on it can't create an account */
        client.auth.signInWithOtp({ email: v, options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: true } }).then(function (r) {
          send.disabled = false;
          if (r.error) {
            var m = String(r.error.message || ""), code = String(r.error.code || "");
            msg.style.color = "var(--bad)";
            msg.textContent = /rate|security purposes/i.test(m) || code === "over_email_send_rate_limit" ? "Too many sign-in emails. Wait a minute and try again."
              : /approved list|database error|saving new user|unexpected_failure|signup|sign up|not allowed|not found|otp_disabled/i.test(m + " " + code) ? "That email isn't on the approved list. Ask the person who shared Travel Monitor with you to add it."
              : "Couldn't send the email: " + m;
            return;
          }
          msg.textContent = "Check your inbox for a sign-in link from Supabase. You can close this tab once you've opened it.";
        });
      });
      overlay = el("dialog", { id: "tm-signin", "aria-labelledby": "tm-signin-h" }, [form]);
      overlay.style.cssText = "border:1px solid var(--line);border-radius:14px;background:var(--surface);color:var(--ink);padding:0;width:calc(100% - 32px);max-width:460px";
      overlay.addEventListener("cancel", function (e) { e.preventDefault(); });
      document.body.appendChild(overlay);
      try { overlay.showModal(); } catch (e) { overlay.setAttribute("open", ""); }
      setTimeout(function () { email.focus(); });
    });
  }
  function hideSignIn() { if (overlay) { try { overlay.close(); } catch (e) {} overlay.remove(); overlay = null; } }
  function addAccountButton() {
    onReady(function () {
      var top = document.querySelector("header.top"); if (!top || document.getElementById("tm-account")) return;
      var who = session && session.user && session.user.email ? session.user.email : "";
      var box = el("div", { id: "tm-account", style: "display:flex;align-items:center;gap:8px;margin-left:auto;font-size:12px;color:var(--muted)" }, [
        el("span", { text: who }),
        el("button", { class: "btn ghost sm", type: "button", text: "Sign out", onclick: function () { client.auth.signOut().then(function () { location.reload(); }); } })
      ]);
      top.appendChild(box);
    });
  }

  client.auth.getSession().then(function (r) {
    if (r.data && r.data.session) { session = r.data.session; addAccountButton(); resolveSession(session); }
    else showSignIn();
  }, function () { showSignIn(); });
  client.auth.onAuthStateChange(function (event, s) {
    if (s) session = s;
    if (event === "SIGNED_IN" && s && !guest) { hideSignIn(); addAccountButton(); resolveSession(s); }
    if (event === "SIGNED_OUT") { session = null; }
  });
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
