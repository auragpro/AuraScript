(function () {
    "use strict";

    var VERSION = "4.6.1";
    var cep = window.__adobe_cep__;
    var nodeRequire = (window.cep_node && window.cep_node.require) || (typeof require === "function" ? require : null);
    var fs = null, path = null, os = null, cp = null;
    try { fs = nodeRequire("fs"); path = nodeRequire("path"); os = nodeRequire("os"); cp = nodeRequire("child_process"); } catch (e) {}

    var $ = function (id) { return document.getElementById(id); };
    document.getElementById("version").textContent = "v" + VERSION;

    function S(v) { return esc(JSON.stringify(String(v))); }
    function J(v) { return esc(JSON.stringify(JSON.stringify(v))); }
    function esc(s) { return s.split(String.fromCharCode(0x2028)).join("\\u2028").split(String.fromCharCode(0x2029)).join("\\u2029"); }

    function extensionPath() {
        if (!cep) return "";
        var p = cep.getSystemPath("extension") || "";
        p = decodeURI(p).replace(/^file:\/{2,3}/, "");
        return p;
    }

    function evalRaw(script) {
        return new Promise(function (resolve) {
            if (!cep) { resolve("EvalScript error."); return; }
            cep.evalScript(script, function (res) { resolve(res); });
        });
    }

    var hostBusy = 0;
    window.__hostBusy = function () { return hostBusy > 0; };
    function host(fn) {
        var args = Array.prototype.slice.call(arguments, 1).join(", ");
        hostBusy++;
        var done = function (v) { hostBusy = Math.max(0, hostBusy - 1); return v; };
        var script = "(function(){try{if(typeof AuraAPI==='undefined')return '{\"ok\":false,\"msg\":\"AuraScript n\\'est pas encore chargé dans After Effects.\"}';" +
            "return AuraAPI." + fn + "(" + args + ");}catch(e){return '{\"ok\":false,\"msg\":\"Erreur : '+String(e.message).replace(/[\"\\\\]/g,' ')+'\"}';}})()";
        return evalRaw(script).then(function (res) {
            done();
            try { return JSON.parse(res); }
            catch (e) { return { ok: false, msg: "Réponse inattendue d'After Effects : " + res }; }
        }, function (e) { done(); throw e; });
    }

    function loadHost() {
        var p = extensionPath();
        if (!p) return Promise.resolve();
        return evalRaw("$.evalFile(" + S(p + "/host/host.jsx") + ")");
    }

    var statusT = 0, statusT2 = 0;
    function status(msg) {
        var el = $("status");
        clearTimeout(statusT); clearTimeout(statusT2);
        el.classList.remove("fade");
        el.textContent = msg || ""; el.title = msg || "";
        if (msg) statusT = setTimeout(function () { el.classList.add("fade"); statusT2 = setTimeout(function () { el.textContent = ""; el.classList.remove("fade"); }, 300); }, 6000);
    }

    function showResult(r, silentOk) {
        if (!r) return;
        if (r.ok) { if (r.msg || !silentOk) status(r.msg || ""); }
        else if (r.msg) { status(r.msg); modal(r.msg, { cancel: false }); }
        return r;
    }

    function modal(text, opts) {
        opts = opts || {};
        return new Promise(function (resolve) {
            $("modalText").textContent = text;
            var inp = $("modalInput");
            if (opts.input !== undefined) { inp.classList.remove("hidden"); inp.value = opts.input || ""; inp.placeholder = opts.placeholder || ""; }
            else inp.classList.add("hidden");
            var sel = $("modalSelect"), hasSel = !!opts.select;
            $("modalSelRow").classList.toggle("hidden", !hasSel);
            if (hasSel) {
                $("modalSelLabel").textContent = opts.selectLabel || "";
                sel.innerHTML = "";
                opts.select.forEach(function (o) { var e = document.createElement("option"); e.value = o.value; e.textContent = o.label; sel.appendChild(e); });
                sel.value = opts.selected || (opts.select[0] ? opts.select[0].value : "");
            }
            function val() { return hasSel ? { text: inp.value, sel: sel.value } : inp.value; }
            $("modalCancel").classList.toggle("hidden", opts.cancel === false);
            $("modal").classList.remove("hidden");
            if (opts.input !== undefined) setTimeout(function () { inp.focus(); inp.select(); }, 30);
            function done(v) {
                $("modal").classList.add("hidden");
                $("modalOk").onclick = $("modalCancel").onclick = null;
                inp.onkeydown = null;
                resolve(v);
            }
            $("modalOk").onclick = function () { done(opts.input !== undefined ? val() : true); };
            $("modalCancel").onclick = function () { done(null); };
            inp.onkeydown = function (e) { if (e.key === "Enter") done(val()); if (e.key === "Escape") done(null); };
        });
    }

    var Theme = (function () {
        var THEMES = [
            { id: "aura", name: "Aura", acc: [184, 176, 255], acc2: "#8fd3ff", tint: "#23203a" },
            { id: "neon", name: "Néon", acc: [80, 200, 255], acc2: "#7cffd4", tint: "#10263a" },
            { id: "sakura", name: "Sakura", acc: [255, 140, 200], acc2: "#ffc2ea", tint: "#3a1a2e" },
            { id: "emerald", name: "Émeraude", acc: [80, 230, 160], acc2: "#c4ff7a", tint: "#12301f" },
            { id: "inferno", name: "Inferno", acc: [255, 128, 64], acc2: "#ffd166", tint: "#3a1d12" },
            { id: "ruby", name: "Rubis", acc: [255, 72, 96], acc2: "#ff9a8b", tint: "#3a1218" },
            { id: "gold", name: "Or", acc: [255, 202, 96], acc2: "#fff1b8", tint: "#33270f" },
            { id: "ice", name: "Glace", acc: [228, 232, 245], acc2: "#ffffff", tint: "#24252e" }
        ];
        var DEF = { eco: false, name: "", style: "studio", id: "aura", hex: "", glow: 100, rad: 6, fs: 11, compact: false, bg: "theme", bg1: "#101018", bg2: "#2a1240", bgImg: "", bgDim: 45, btn: "dark", btnHex: "#3a2a6a", btnA: 100, anim: true, animDir: "lr", animSpd: 3, light: "edge", li: 45 };
        var BTN_SW = ["#2a2a33", "#3a2a6a", "#1f3a66", "#165a5a", "#1f5a33", "#6a3a14", "#6a1f2e", "#55204f"];
        var BG_SW = ["#000000", "#0d0d10", "#101826", "#0f1f2e", "#1a1030", "#2a1240", "#0f2418", "#2a0f14"];
        var st = {};
        function load() { try { st = JSON.parse(localStorage.getItem("aura.theme") || "{}"); } catch (e) { st = {}; } for (var k in DEF) if (st[k] === undefined) st[k] = DEF[k]; }
        function save() { try { localStorage.setItem("aura.theme", JSON.stringify(st)); } catch (e) {} }
        function hexRgb(h) { var m = /^#?([0-9a-f]{6})$/i.exec(String(h || "").trim()); if (!m) return null; var n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
        function mix(a, b, t) { return a.map(function (v, i) { return Math.round(v + (b[i] - v) * t); }); }
        function toHex(c) { return "#" + c.map(function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); }
        function current() {
            var rgb = hexRgb(st.hex);
            if (rgb) return { acc: rgb, acc2: toHex(mix(rgb, [255, 255, 255], 0.45)), tint: toHex(mix([15, 14, 18], rgb, 0.18)) };
            for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === st.id) return THEMES[i];
            return THEMES[0];
        }
        function apply() {
            var t = current(), r = document.documentElement.style, gk = st.glow / 100;
            r.setProperty("--acc-rgb", t.acc.join(", "));
            r.setProperty("--acc2", t.acc2);
            r.setProperty("--acc2-rgb", (hexRgb(t.acc2) || [143, 211, 255]).join(", "));
            r.setProperty("--tint", t.tint);
            r.setProperty("--gk", String(gk));
            r.setProperty("--rad", st.rad + "px");
            r.setProperty("--fs", st.fs + "px");
            document.body.classList.toggle("compact", !!st.compact);
            var eco = !!st.eco;
            document.body.classList.toggle("eco", eco);
            window.__eco = eco;
            showName();
            var studio = st.style !== "neon" || eco;
            document.body.classList.toggle("studio", studio);
            var reduce = false; try { reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) {}
            var on = !!st.anim && !reduce && !studio && !eco;
            document.body.classList.toggle("anim-on", on);
            var dir = st.animDir === "diag" ? "diag" : "lr";
            ["lr", "diag", "both"].forEach(function (d) { document.body.classList.toggle("anim-" + d, on && dir === d); });
            document.body.classList.toggle("edge", on && st.light !== "beam");
            document.body.classList.toggle("beam", on && st.light !== "edge");
            r.setProperty("--li", String(Math.max(0, Math.min(1, st.li / 100))));
            placeLights();
            r.setProperty("--spd", String([0, 0.5, 0.75, 1, 1.4, 2][st.animSpd] || 1));
            applyBg();
            applyBtn(t);
            window.__glowColor = gk > 0 && !studio && !eco ? "rgba(" + t.acc.join(",") + "," + Math.min(1, 0.75 * gk) + ")" : null;
            try { requestAnimationFrame(function () { drawEditor(); drawThumbs(); }); } catch (e) {}
        }
        function applyBtn(t) {
            var r = document.documentElement.style, c;
            if (st.btn === "theme") c = mix([20, 19, 26], t.acc, 0.38);
            else if (st.btn === "custom" && hexRgb(st.btnHex)) c = hexRgb(st.btnHex);
            else c = st.style !== "neon" ? [30, 30, 34] : [32, 31, 39];
            var c2 = mix(c, [0, 0, 0], 0.25);
            var lum = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
            r.setProperty("--btn-rgb", c.join(", "));
            r.setProperty("--btn-rgb2", c2.join(", "));
            r.setProperty("--btn-a", String(Math.max(0, Math.min(1, st.btnA / 100))));
            r.setProperty("--btn-text", lum > 0.62 && st.btnA > 45 ? "#15131c" : "#eceaf6");
        }
        function fileUrl(p) { return "file:///" + encodeURI(String(p).replace(/\\/g, "/")).replace(/#/g, "%23").replace(/\?/g, "%3F"); }
        function applyBg() {
            var b = document.body.style;
            b.background = ""; b.backgroundImage = ""; b.backgroundColor = "";
            if (st.bg === "color" && hexRgb(st.bg1)) b.background = st.bg1;
            else if (st.bg === "grad" && hexRgb(st.bg1) && hexRgb(st.bg2)) b.background = "linear-gradient(160deg, " + st.bg1 + " 0%, " + st.bg2 + " 100%)";
            else if (st.bg === "image" && st.bgImg) {
                var d = Math.max(0, Math.min(0.9, st.bgDim / 100));
                b.backgroundColor = "#0f0e12";
                b.backgroundImage = "linear-gradient(rgba(10,9,13," + d + "), rgba(10,9,13," + d + ")), url(\"" + fileUrl(st.bgImg) + "\")";
                b.backgroundSize = "cover"; b.backgroundPosition = "center"; b.backgroundRepeat = "no-repeat";
            }
        }
        var plT = 0;
        function placeLights() {
            clearTimeout(plT);
            if (!document.body.classList.contains("anim-on")) return;
            plT = setTimeout(function () {
                var W = window.innerWidth || 1, H = window.innerHeight || 1;
                Array.prototype.forEach.call(document.querySelectorAll(".btn, .tab, .card"), function (el) {
                    var rc = el.getBoundingClientRect();
                    if (!rc.width) return;
                    var x = Math.max(0, Math.min(1, (rc.left + rc.width / 2) / W)), y = Math.max(0, Math.min(1, (rc.top + rc.height / 2) / H));
                    el.style.setProperty("--lx", x.toFixed(3));
                    el.style.setProperty("--ld", ((x + y) / 2).toFixed(3));
                });
            }, 60);
        }
        window.addEventListener("resize", placeLights);
        document.addEventListener("click", function (e) { if (e.target.closest && e.target.closest(".tab, .fx-cat-head")) placeLights(); });
        function sync() {
            Array.prototype.forEach.call(document.querySelectorAll(".th-sw"), function (b) { b.classList.toggle("on", !st.hex && b.getAttribute("data-id") === st.id); });
            $("thHex").value = st.hex || "";
            if (document.activeElement !== $("thName")) $("thName").value = st.name || "";
            Array.prototype.forEach.call(document.querySelectorAll("#thStyle button"), function (b) { b.classList.toggle("on", b.getAttribute("data-m") === (st.style === "neon" ? "neon" : "studio")); });
            Array.prototype.forEach.call(document.querySelectorAll(".studio-note"), function (n) { n.classList.toggle("hidden", st.style === "neon"); });
            $("thGlow").value = st.glow; $("thGlowV").textContent = st.glow + "%";
            $("thRad").value = st.rad; $("thRadV").textContent = st.rad + "px";
            $("thFs").value = st.fs; $("thFsV").textContent = st.fs + "px";
            $("thCompact").checked = !!st.compact;
            $("thEco").checked = !!st.eco;
            Array.prototype.forEach.call(document.querySelectorAll("#thBgMode button"), function (b) { b.classList.toggle("on", b.getAttribute("data-m") === st.bg); });
            $("thBgColorBox").classList.toggle("hidden", st.bg !== "color" && st.bg !== "grad");
            $("thBg2Row").classList.toggle("hidden", st.bg !== "grad");
            $("thBg1L").textContent = st.bg === "grad" ? "Couleur 1" : "Couleur";
            $("thBgImgBox").classList.toggle("hidden", st.bg !== "image");
            if (document.activeElement !== $("thBg1")) $("thBg1").value = st.bg1 || "";
            if (document.activeElement !== $("thBg2")) $("thBg2").value = st.bg2 || "";
            $("thBgDim").value = st.bgDim; $("thBgDimV").textContent = st.bgDim + "%";
            $("thAnim").checked = !!st.anim;
            Array.prototype.forEach.call(document.querySelectorAll("#thAnimDir button"), function (b) { b.classList.toggle("on", b.getAttribute("data-m") === (st.animDir === "diag" ? "diag" : "lr")); });
            Array.prototype.forEach.call(document.querySelectorAll("#thLight button"), function (b) { b.classList.toggle("on", b.getAttribute("data-m") === st.light); });
            $("thLi").value = st.li; $("thLiV").textContent = st.li + "%";
            $("thAnimSpd").value = st.animSpd; $("thAnimSpdV").textContent = ["", "Lent", "Doux", "Normal", "Vif", "Rapide"][st.animSpd] || "";
            Array.prototype.forEach.call(document.querySelectorAll("#thBtnMode button"), function (b) { b.classList.toggle("on", b.getAttribute("data-m") === st.btn); });
            $("thBtnCustom").classList.toggle("hidden", st.btn !== "custom");
            if (document.activeElement !== $("thBtnHex")) $("thBtnHex").value = st.btnHex || "";
            $("thBtnA").value = st.btnA; $("thBtnAV").textContent = st.btnA + "%";
            $("thBgPick").textContent = st.bgImg ? "Image : " + st.bgImg.split(/[\\\/]/).pop() : "Choisir une image...";
        }
        function showName() {
            var nm = String(st.name || "").replace(/^\s+|\s+$/g, "") || "AuraScript";
            var el = $("brandName"); if (el && el.textContent !== nm) { el.textContent = nm; document.title = nm; }
        }
        function tabSync(quiet) {
            if (!fs) return;
            try {
                var mf = path.join(extensionPath(), "CSXS", "manifest.xml"), x = fs.readFileSync(mf, "utf8");
                var nm = String(st.tab || "").replace(/^\s+|\s+$/g, "") || "AuraScript";
                var e = nm.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
                var nx = x.replace(/<Menu>[\s\S]*?<\/Menu>/, "<Menu>" + e + "</Menu>");
                if (nx !== x) { fs.writeFileSync(mf, nx, "utf8"); if (!quiet) status("Nom de l'onglet changé : redémarre After Effects pour le voir."); }
            } catch (err) { if (!quiet) status("Impossible de changer le nom de l'onglet : " + err.message); }
        }
        var tabT = 0;
        var nameT = 0;
        function setName(v) { st.name = v; showName(); clearTimeout(nameT); nameT = setTimeout(save, 400); }
        function set(k, v) { st[k] = v; save(); apply(); sync(); }
        function init() {
            load(); apply();
            THEMES.forEach(function (t) {
                var b = document.createElement("button");
                b.className = "th-sw"; b.setAttribute("data-id", t.id); b.title = t.name; b.textContent = t.name;
                b.style.background = "linear-gradient(135deg, " + t.tint + " 0%, rgb(" + t.acc.join(",") + ") 70%, " + t.acc2 + " 100%)";
                b.style.setProperty("--sw", "rgb(" + t.acc.join(",") + ")");
                b.onclick = function () { st.hex = ""; set("id", t.id); };
                $("thGrid").appendChild(b);
            });
            $("thHex").addEventListener("input", function () { var v = this.value.trim(); if (!v) { set("hex", ""); return; } if (hexRgb(v)) set("hex", v.charAt(0) === "#" ? v : "#" + v); });
            $("thName").addEventListener("input", function () { setName(this.value.slice(0, 24)); });
            $("thTab").value = st.tab || "";
            $("thTab").addEventListener("input", function () { st.tab = this.value.slice(0, 30); save(); clearTimeout(tabT); tabT = setTimeout(function () { tabSync(false); }, 800); });
            tabSync(true);
            Array.prototype.forEach.call(document.querySelectorAll("#thStyle button"), function (b) { b.onclick = function () { set("style", b.getAttribute("data-m")); }; });
            $("thGlow").addEventListener("input", function () { set("glow", Number(this.value)); });
            $("thRad").addEventListener("input", function () { set("rad", Number(this.value)); });
            $("thFs").addEventListener("input", function () { set("fs", Number(this.value)); });
            $("thCompact").addEventListener("change", function () { set("compact", this.checked); });
            $("thEco").addEventListener("change", function () { set("eco", this.checked); });
            Array.prototype.forEach.call(document.querySelectorAll("#thBgMode button"), function (b) {
                b.onclick = function () {
                    var m = b.getAttribute("data-m");
                    if (m === "image" && !st.bgImg) { st.bg = "image"; save(); sync(); $("thBgPick").click(); return; }
                    set("bg", m);
                };
            });
            BG_SW.forEach(function (c) {
                var b = document.createElement("button"); b.style.background = c; b.title = c;
                b.onclick = function () { st.bg1 = c; if (st.bg !== "grad") st.bg = "color"; save(); apply(); sync(); };
                $("thBgSw").appendChild(b);
            });
            $("thBg1").addEventListener("input", function () { var v = this.value.trim(); if (hexRgb(v)) set("bg1", v.charAt(0) === "#" ? v : "#" + v); });
            $("thBg2").addEventListener("input", function () { var v = this.value.trim(); if (hexRgb(v)) set("bg2", v.charAt(0) === "#" ? v : "#" + v); });
            $("thBgDim").addEventListener("input", function () { set("bgDim", Number(this.value)); });
            Array.prototype.forEach.call(document.querySelectorAll("#thBtnMode button"), function (b) {
                b.onclick = function () { set("btn", b.getAttribute("data-m")); };
            });
            $("thAnim").addEventListener("change", function () { set("anim", this.checked); });
            Array.prototype.forEach.call(document.querySelectorAll("#thAnimDir button"), function (b) {
                b.onclick = function () { st.anim = true; set("animDir", b.getAttribute("data-m")); };
            });
            $("thAnimSpd").addEventListener("input", function () { set("animSpd", Number(this.value)); });
            Array.prototype.forEach.call(document.querySelectorAll("#thLight button"), function (b) {
                b.onclick = function () { st.anim = true; set("light", b.getAttribute("data-m")); };
            });
            $("thLi").addEventListener("input", function () { set("li", Number(this.value)); });
            BTN_SW.forEach(function (c) {
                var b = document.createElement("button"); b.style.background = c; b.title = c;
                b.onclick = function () { st.btnHex = c; set("btn", "custom"); };
                $("thBtnSw").appendChild(b);
            });
            $("thBtnHex").addEventListener("input", function () { var v = this.value.trim(); if (hexRgb(v)) { st.btnHex = v.charAt(0) === "#" ? v : "#" + v; set("btn", "custom"); } });
            $("thBtnA").addEventListener("input", function () { set("btnA", Number(this.value)); });
            $("thBgPick").onclick = function () {
                host("bgPickImage").then(function (r) {
                    if (r && r.ok && r.data) { st.bgImg = r.data; st.bg = "image"; save(); apply(); sync(); }
                    else if (!st.bgImg) { st.bg = "theme"; save(); apply(); sync(); }
                });
            };
            $("thReset").onclick = function () { st = JSON.parse(JSON.stringify(DEF)); save(); apply(); sync(); };
            var pop = $("themePop");
            $("btnTheme").onclick = function (e) { e.stopPropagation(); pop.classList.toggle("hidden"); sync(); };
            document.addEventListener("pointerdown", function (e) { if (!pop.classList.contains("hidden") && !pop.contains(e.target) && !$("btnTheme").contains(e.target)) pop.classList.add("hidden"); });
            sync();
        }
        return { init: init };
    })();

    var tabs = document.querySelectorAll(".tab");
    function showPage(p) {
        for (var i = 0; i < tabs.length; i++) tabs[i].classList.toggle("active", tabs[i].getAttribute("data-page") === p);
        ["tools", "intro", "curve", "presets", "valo"].forEach(function (name) { $("page-" + name).classList.toggle("hidden", name !== p); });
        $("scroller").scrollTop = 0;
        try { localStorage.setItem("aura.page", p); } catch (e) {}
        if (p === "curve") requestAnimationFrame(function () { drawEditor(); drawThumbs(); });
        if (p === "presets") setTimeout(function () { try { $("fxSearch").focus(); } catch (e) {} }, 50);
    }
    for (var ti = 0; ti < tabs.length; ti++) tabs[ti].addEventListener("click", function () { showPage(this.getAttribute("data-page")); });

    var ALIGN_TIPS = [["Haut gauche", "Haut centre", "Haut droite"], ["Milieu gauche", "Centre", "Milieu droite"], ["Bas gauche", "Bas centre", "Bas droite"]];
    (function buildAlign() {
        var g = $("alignGrid");
        for (var v = 0; v < 3; v++) for (var h = 0; h < 3; h++) {
            var b = document.createElement("button");
            b.className = "btn" + (h === 1 && v === 1 ? " center" : "");
            b.textContent = "+";
            b.title = ALIGN_TIPS[v][h];
            (function (hh, vv) { b.addEventListener("click", function () { host("align", hh, vv).then(function (r) { showResult(r); }); }); })(h, v);
            g.appendChild(b);
        }
    })();

    Array.prototype.forEach.call(document.querySelectorAll("[data-span]"), function (b) {
        b.addEventListener("click", function () { host("span", S(b.getAttribute("data-span"))).then(function (r) { showResult(r); }); });
    });
    $("btnPrecomp").onclick = function () { host("precomp").then(function (r) { showResult(r, true); }); };
    $("btnUncomp").onclick = function () { host("uncomp").then(function (r) { showResult(r, true); }); };
    $("btnAnchor").onclick = function () { host("anchor").then(function (r) { showResult(r); }); };
    $("btnBevel").onclick = function () {
        var v = parseFloat($("bevelSize").value); if (!(v >= 0)) v = 5;
        try { localStorage.setItem("aura.bevel", String(v)); } catch (e) {}
        host("styledText", J(v)).then(function (r) { showResult(r); });
    };
    try { var bs = localStorage.getItem("aura.bevel"); if (bs) $("bevelSize").value = bs; } catch (e) {}
    function fpState() { host("fastPreviewState").then(function (r) { $("btnFastPrev").classList.toggle("on", !!(r && r.data && r.data.on)); }); }
    $("btnFastPrev").onclick = function () {
        host("fastPreview").then(function (r) { if (r && r.data) $("btnFastPrev").classList.toggle("on", !!r.data.on); showResult(r); });
    };
    fpState();
    $("btnPurge").onclick = function () { host("purgeRam").then(function (r) { showResult(r); }); };
    document.querySelector('.tab[data-page="tools"]').addEventListener("click", fpState);
    $("btnBevelSel").onclick = function () {
        var v = parseFloat($("bevelSelSize").value); if (!(v >= 0)) v = 5;
        try { localStorage.setItem("aura.bevelSel", String(v)); } catch (e) {}
        host("bevelSelected", J(v)).then(function (r) { showResult(r); });
    };
    try { var bss = localStorage.getItem("aura.bevelSel"); if (bss) $("bevelSelSize").value = bss; } catch (e) {}
    $("btnFill").onclick = function () { host("fitLayers", J("fill")).then(function (r) { showResult(r); }); };
    $("btnReverse").onclick = function () { host("reverse").then(function (r) { showResult(r); }); };
    $("btnDuplicate").onclick = function () { host("duplicate").then(function (r) { showResult(r); }); };
    $("btnSolid").onclick = function () { Picker.close(); host("solid", J(Picker.value())).then(function (r) { showResult(r); }); };

    var PasteImage = (function () {
        var IMG_OK = /\.(png|jpe?g|gif|bmp|tiff?|psd|tga|exr|ai|eps|pdf|svg|mp4|mov|m4v)$/i;
        var TIKTOK = /^https?:\/\/([a-z0-9-]+\.)*tiktok\.com\//i;
        var IMG_ANY = /\.(png|jpe?g|gif|bmp|tiff?|psd|tga|exr|webp|avif|heic|ico|jfif)$/i;
        function stamp() { var d = new Date(); function p(n) { return ("0" + n).slice(-2); } return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "_" + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()); }
        function imgDir() { var d = path.join(process.env.APPDATA || os.homedir(), "AuraScript", "images"); fs.mkdirSync(d, { recursive: true }); return d; }
        function spawnText(exe, args) {
            return new Promise(function (resolve) {
                var out = "", err = "", p;
                try { p = cp.spawn(exe, args, { windowsHide: true }); } catch (e) { resolve({ code: -1, out: "", err: String(e) }); return; }
                p.stdout.on("data", function (d) { out += d.toString(); });
                p.stderr.on("data", function (d) { err += d.toString(); });
                p.on("error", function (e) { resolve({ code: -1, out: out, err: String(e) }); });
                p.on("close", function (c) { resolve({ code: c, out: out, err: err }); });
            });
        }
        function readClipboard(outPng) {
            var ps = [
                "Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing",
                "$o = '" + outPng.replace(/'/g, "''") + "'",
                "$d = [Windows.Forms.Clipboard]::GetDataObject()",
                "if ($d -eq $null) { 'EMPTY'; exit }",
                "if ($d.GetDataPresent('PNG')) { $s = $d.GetData('PNG'); $f = [IO.File]::Create($o); $s.Position = 0; $s.CopyTo($f); $f.Close(); 'PNG'; exit }",
                "if ($d.GetDataPresent([Windows.Forms.DataFormats]::FileDrop)) { $l = $d.GetData([Windows.Forms.DataFormats]::FileDrop); [Console]::OutputEncoding = [Text.Encoding]::UTF8; 'FILE:' + $l[0]; exit }",
                "$img = [Windows.Forms.Clipboard]::GetImage(); if ($img -ne $null) { $img.Save($o, [Drawing.Imaging.ImageFormat]::Png); 'DIB'; exit }",
                "$t = [Windows.Forms.Clipboard]::GetText(); if ($t) { [Console]::OutputEncoding = [Text.Encoding]::UTF8; 'TEXT:' + $t.Trim(); exit }",
                "'EMPTY'"
            ].join("\n");
            var enc = Buffer.from(ps, "utf16le").toString("base64");
            return spawnText("powershell.exe", ["-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-EncodedCommand", enc]).then(function (r) {
                return String(r.out || "").trim().split(/\r?\n/).pop() || ("ERR:" + r.err);
            });
        }
        function ffmpegPath() {
            var base = path.join(process.env.APPDATA || os.homedir(), "AuraScript", "whisper", "ffmpeg");
            function find(dir, depth) {
                try {
                    var items = fs.readdirSync(dir, { withFileTypes: true }), i;
                    for (i = 0; i < items.length; i++) if (items[i].isFile() && /^ffmpeg\.exe$/i.test(items[i].name)) return path.join(dir, items[i].name);
                    if (depth < 4) for (i = 0; i < items.length; i++) if (items[i].isDirectory()) { var r = find(path.join(dir, items[i].name), depth + 1); if (r) return r; }
                } catch (e) {}
                return null;
            }
            return find(base, 0);
        }
        function ensureImportable(file) {
            if (IMG_OK.test(file)) return Promise.resolve(file);
            var ff = ffmpegPath();
            if (!ff) return Promise.reject(new Error("Ce format d'image n'est pas lu par After Effects. Copie plutôt l'image elle-même (clic droit > Copier l'image)."));
            var out = file.replace(/\.[^.\\\/]+$/, "") + ".png";
            return spawnText(ff, ["-hide_banner", "-loglevel", "error", "-y", "-i", file, "-frames:v", "1", out]).then(function (r) {
                if (r.code !== 0 || !fs.existsSync(out)) throw new Error("Conversion de l'image impossible.");
                return out;
            });
        }
        function toolsDir() { var d = path.join(process.env.APPDATA || os.homedir(), "AuraScript", "tools"); fs.mkdirSync(d, { recursive: true }); return d; }
        function ytdlp() { return path.join(toolsDir(), "yt-dlp.exe"); }
        function ensureYtdlp() {
            var exe = ytdlp();
            try { if (fs.statSync(exe).size > 1000000) return Promise.resolve(exe); } catch (e) {}
            return modal("Première vidéo TikTok : AuraScript va télécharger l'outil yt-dlp (environ 18 Mo, une seule fois).\n\nContinuer ?").then(function (yes) {
                if (!yes) throw new Error("");
                status("Téléchargement de yt-dlp (une seule fois)...");
                var part = exe + ".part";
                return spawnText("curl.exe", ["-s", "-L", "--fail", "-o", part, "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe"]).then(function (r) {
                    if (r.code !== 0) throw new Error("Le téléchargement de yt-dlp a échoué. Vérifie ta connexion internet.");
                    fs.renameSync(part, exe);
                    return exe;
                });
            });
        }
        function runYtdlp(exe, args) {
            return new Promise(function (resolve) {
                var out = "", p;
                try { p = cp.spawn(exe, args, { windowsHide: true }); } catch (e) { resolve({ code: -1, out: String(e) }); return; }
                try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) {}
                function onData(d) {
                    var t = d.toString(); out += t; if (out.length > 20000) out = out.slice(-10000);
                    var m = /\[download\]\s+([\d.]+)%/.exec(t);
                    if (m) status("Téléchargement de la vidéo TikTok... " + Math.floor(parseFloat(m[1])) + " %");
                }
                p.stdout.on("data", onData); p.stderr.on("data", onData);
                p.on("error", function (e) { resolve({ code: -1, out: out + String(e) }); });
                p.on("close", function (c) { resolve({ code: c, out: out }); });
            });
        }
        function saveLink(file, url) { try { fs.writeFileSync(file.replace(/\.[^.]+$/, "") + ".url.txt", String(url), "utf8"); } catch (e) {} }
        function readLink(file) { try { var u = fs.readFileSync(file.replace(/\.[^.]+$/, "") + ".url.txt", "utf8").trim(); return /^https?:\/\//.test(u) ? u : null; } catch (e) { return null; } }
        function bestAudio(url, base) {
            if (!fs.existsSync(ytdlp())) return Promise.resolve(null);
            var dir = path.dirname(base), name = path.basename(base) + "_src";
            var args = ["--no-playlist", "--newline", "--no-part", "--restrict-filenames",
                "-f", "ba/b", "-S", "abr,asr", "-o", path.join(dir, name + ".%(ext)s"), url];
            return runYtdlp(ytdlp(), args).then(function (r) {
                var f = fs.readdirSync(dir).filter(function (n) { return n.indexOf(name + ".") === 0; })[0];
                return (r.code === 0 && f) ? path.join(dir, f) : null;
            }).catch(function () { return null; });
        }
        function needFF() {
            var f = ffmpegPath(); if (f) return Promise.resolve(f);
            return (window.__getFF ? window.__getFF() : Promise.resolve(false)).then(function () { return ffmpegPath(); });
        }
        function to60(src, url) {
            return needFF().then(function (ff) {
                if (!ff) return src;
                var out = src.replace(/\.[^.]+$/, "") + "_60.mov";
                status("Conversion en 60 i/s sans perte (ProRes)...");
                return spawnText(ff, ["-hide_banner", "-loglevel", "error", "-y", "-i", src, "-map", "0:v:0", "-map", "0:a:0?", "-vf", "fps=60", "-c:v", "prores_ks", "-profile:v", "3", "-pix_fmt", "yuv422p10le", "-vendor", "apl0", "-c:a", "pcm_s16le", out]).then(function (x) {
                    if (x.code === 0 && fs.existsSync(out)) { try { fs.unlinkSync(src); } catch (e) {} saveLink(out, url); return out; }
                    return src;
                });
            });
        }
        function downloadTikTok(url) {
            return needFF().then(ensureYtdlp).then(function (exe) {
                var dir = path.join(process.env.APPDATA || os.homedir(), "AuraScript", "videos");
                fs.mkdirSync(dir, { recursive: true });
                var name = "tiktok_" + stamp();
                var args = ["--no-playlist", "--newline", "--no-part", "--restrict-filenames",
                    "-f", "bv*+ba/b", "-S", "res,br,fps,vbr,abr",
                    "--merge-output-format", "mkv", "-o", path.join(dir, name + ".%(ext)s")];
                var ff = ffmpegPath();
                if (ff) args.push("--ffmpeg-location", path.dirname(ff));
                args.push(url);
                function find() {
                    var f = fs.readdirSync(dir).filter(function (n) { return n.indexOf(name + ".") === 0 && /\.(mp4|mov|m4v|mkv|webm)$/i.test(n); })[0];
                    return f ? path.join(dir, f) : null;
                }
                status("Téléchargement de la vidéo TikTok...");
                return runYtdlp(exe, args).then(function (r) {
                    var f = find();
                    if (r.code === 0 && f) { saveLink(f, url); return to60(f, url); }
                    status("Mise à jour de yt-dlp...");
                    return runYtdlp(exe, ["-U"]).then(function () { return runYtdlp(exe, args); }).then(function (r2) {
                        var f2 = find();
                        if (r2.code === 0 && f2) { saveLink(f2, url); return to60(f2, url); }
                        var why = (r2.out.match(/ERROR:.*$/m) || [""])[0];
                        throw new Error("Impossible de récupérer cette vidéo TikTok." + (why ? "\n\n" + why.slice(0, 300) : "") + "\n\nVérifie que le lien est public et réessaie.");
                    });
                });
            });
        }

        function download(url, base) {
            var tmp = base + ".dl";
            return spawnText("curl.exe", ["-s", "-L", "--fail", "-A", "Mozilla/5.0", "-o", tmp, "-w", "%{content_type}", url]).then(function (r) {
                if (r.code !== 0 || !fs.existsSync(tmp)) throw new Error("Impossible de télécharger l'image depuis ce lien.");
                var ct = String(r.out || "").toLowerCase(), ext = null;
                var m = /image\/([a-z0-9.+-]+)/.exec(ct);
                if (m) ext = { jpeg: "jpg", "svg+xml": "svg", "x-icon": "ico", "vnd.microsoft.icon": "ico" }[m[1]] || m[1];
                if (!ext) { var u = /\.(png|jpe?g|gif|webp|avif|bmp|tiff?|svg)(\?|#|$)/i.exec(url); if (u) ext = u[1].toLowerCase(); }
                if (!ext) { try { fs.unlinkSync(tmp); } catch (e) {} throw new Error("Ce lien ne mène pas à une image. Fais clic droit sur l'image > Copier l'image."); }
                var dest = base + "." + ext;
                fs.renameSync(tmp, dest);
                return dest;
            });
        }
        function run() {
            if (!fs || !cp) { modal("Cette fonction a besoin de Node.js, qui n'est pas disponible dans ce panneau.", { cancel: false }); return; }
            if (process.platform !== "win32") { modal("Coller une image fonctionne pour l'instant sur Windows.", { cancel: false }); return; }
            var base = path.join(imgDir(), "image_" + stamp()), png = base + ".png";
            status("Lecture du presse-papiers...");
            readClipboard(png).then(function (res) {
                if (res === "PNG" || res === "DIB") return png;
                if (res.indexOf("FILE:") === 0) {
                    var f = res.slice(5).trim();
                    if (!IMG_ANY.test(f) && !IMG_OK.test(f)) throw new Error("Le fichier copié n'est pas une image.");
                    return f;
                }
                if (res.indexOf("TEXT:") === 0) {
                    var t = res.slice(5).trim();
                    if (/^https?:\/\/\S+$/i.test(t)) { status("Téléchargement de l'image..."); return download(t, base); }
                    if (/^[a-z]:\\.+/i.test(t) && fs.existsSync(t)) return t;
                    throw new Error("Le presse-papiers contient du texte, pas une image.\n\nSur Google ou Pinterest : clic droit sur l'image > Copier l'image.\nPour un lien TikTok, colle-le dans la case juste en dessous.");
                }
                if (res.indexOf("ERR:") === 0) throw new Error("Lecture du presse-papiers impossible.\n" + res.slice(4).slice(-300));
                throw new Error("Aucune image dans le presse-papiers.\n\nSur Google ou Pinterest : clic droit sur l'image > Copier l'image, puis reclique ici.");
            }).then(ensureImportable).then(function (file) {
                return host("importImage", J(file)).then(function (r) { showResult(r); });
            }).catch(function (e) {
                status("");
                var m = e && e.message !== undefined ? e.message : String(e);
                if (m) modal(m, { cancel: false });
            });
        }
        var ttBusy = false;
        function tiktok() {
            if (ttBusy) return;
            if (!fs || !cp) { modal("Cette fonction a besoin de Node.js, qui n'est pas disponible dans ce panneau.", { cancel: false }); return; }
            var box = $("ttUrl"), btn = $("btnTikTok");
            var link = (/https?:\/\/\S+/i.exec(box.value) || [])[0];
            if (!link || !TIKTOK.test(link)) { modal("Colle un lien TikTok valide.\n\nSur TikTok : Partager > Copier le lien.", { cancel: false }); return; }
            ttBusy = true; box.disabled = true; btn.disabled = true;
            downloadTikTok(link).then(function (file) {
                return host("importImage", J(file), true).then(function (r) { showResult(r); if (r.ok) box.value = ""; });
            }).catch(function (e) {
                status("");
                var m = e && e.message !== undefined ? e.message : String(e);
                if (m) modal(m, { cancel: false });
            }).then(function () { ttBusy = false; box.disabled = false; btn.disabled = false; });
        }
        function extractAudio() {
            if (fs && cp && !ffmpegPath() && window.__getFF) { window.__getFF().then(function () { if (ffmpegPath()) extractAudio(); else host("splitAudio").then(function (r) { showResult(r); }); }); return; }
            var ff = (fs && cp) ? ffmpegPath() : null;
            if (!ff) { host("splitAudio").then(function (r) { showResult(r); }); return; }
            host("videoLayers").then(function (r) {
                if (!r.ok) { showResult(r); return; }
                var dir = path.join(process.env.APPDATA || os.homedir(), "AuraScript", "audio");
                fs.mkdirSync(dir, { recursive: true });
                var list = r.data.sort(function (a, b) { return b.index - a.index; }), i = 0;
                function next() {
                    if (i >= list.length) return;
                    var v = list[i++];
                    var base = path.join(dir, path.basename(v.path).replace(/\.[^.]+$/, "").replace(/[^\w\-]+/g, "_").slice(0, 60) + "_" + stamp());
                    status("Extraction du son en MP3" + (list.length > 1 ? " (" + i + "/" + list.length + ")" : "") + "...");
                    var mp3 = base + ".mp3", link = readLink(v.path), srcAudio = null;
                    Promise.resolve(null).then(function (src) {
                        srcAudio = src;
                        status("Conversion en MP3 haute qualit\u00e9...");
                        return spawnText(ff, ["-hide_banner", "-loglevel", "error", "-y", "-i", src || v.path, "-vn", "-map", "0:a:0", "-c:a", "libmp3lame", "-b:a", "320k", "-compression_level", "0", mp3]);
                    }).then(function (x) {
                        if (srcAudio) { try { fs.unlinkSync(srcAudio); } catch (e) {} }
                        if (x.code === 0 && fs.existsSync(mp3)) return mp3;
                        var wav = base + ".wav";
                        return spawnText(ff, ["-hide_banner", "-loglevel", "error", "-y", "-i", v.path, "-vn", "-c:a", "pcm_s16le", wav]).then(function (y) {
                            if (y.code === 0 && fs.existsSync(wav)) return wav;
                            throw new Error(String(x.err || y.err || "").slice(-300));
                        });
                    }).then(function (file) {
                        return host("placeAudio", v.compId, v.index, J(file)).then(function (r2) { showResult(r2); next(); });
                    }).catch(function (e) {
                        modal("Impossible d'extraire le son de « " + v.name + " ».\n" + (e && e.message ? e.message : ""), { cancel: false });
                        next();
                    });
                }
                next();
            });
        }
        return { run: run, tiktok: tiktok, extractAudio: extractAudio };
    })();
    $("btnPasteImg").onclick = function () { PasteImage.run(); };
    $("btnTikTok").onclick = function () { PasteImage.tiktok(); };
    $("btnExtractAudio").onclick = function () { PasteImage.extractAudio(); };
    $("btnFaster").onclick = function () { host("speed", 2).then(function (r) { showResult(r); }); };
    $("btnSlower").onclick = function () { host("speed", 0.5).then(function (r) { showResult(r); }); };
    $("ttUrl").addEventListener("keydown", function (e) { if (e.key === "Enter") PasteImage.tiktok(); });

    var Fx = (function () {
        var lib = { items: [], folders: [] }, closed = {}, delMode = false, picked = {};
        function file() { return path.join(process.env.APPDATA || os.homedir(), "AuraScript", "fx-presets.json"); }
        function load() {
            try { var d = JSON.parse(fs.readFileSync(file(), "utf8")); lib.items = d.items || []; lib.folders = d.folders || []; } catch (e) { lib = { items: [], folders: [] }; }
            try { closed = JSON.parse(localStorage.getItem("aura.fxClosed") || "{}"); } catch (e) { closed = {}; }
        }
        function save() {
            try { fs.mkdirSync(path.dirname(file()), { recursive: true }); fs.writeFileSync(file(), JSON.stringify(lib, null, 1), "utf8"); } catch (e) { status("Impossible d'enregistrer la liste des presets : " + e.message); }
        }
        function nameOf(p) { return path.basename(p).replace(/\.ffx$/i, ""); }
        function scan(dir, depth, out) {
            var items; try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
            items.forEach(function (it) {
                var full = path.join(dir, it.name);
                if (it.isDirectory() && depth < 6) scan(full, depth + 1, out);
                else if (it.isFile() && /\.ffx$/i.test(it.name)) out.push(full);
            });
            return out;
        }
        function addFolder(dir, quiet) {
            var found = scan(dir, 0, []), added = 0, base = path.basename(dir);
            found.forEach(function (f) {
                if (lib.items.some(function (x) { return x.path.toLowerCase() === f.toLowerCase(); })) return;
                var rel = path.relative(dir, path.dirname(f));
                var cat = rel ? rel.split(/[\\\/]/)[0] : base;
                lib.items.push({ name: nameOf(f), path: f, cat: cat });
                added++;
            });
            if (lib.folders.indexOf(dir) < 0) lib.folders.push(dir);
            if (!quiet) status(added + " preset(s) ajouté(s) depuis « " + base + " ».");
            return added;
        }
        function render() {
            var box = $("fxList"), q = $("fxSearch").value.trim().toLowerCase();
            $("fxClear").classList.toggle("hidden", !q);
            box.innerHTML = "";
            if (!lib.items.length) {
                box.innerHTML = '<div class="fx-empty">Aucun preset pour l\'instant.<br>Clique sur « Ajouter dossier » pour ajouter un dossier de presets .ffx (chaque sous-dossier devient une catégorie), ou sur « Ajouter presets » pour choisir des fichiers.</div>';
                return;
            }
            var cats = {}, order = [];
            lib.items.forEach(function (it, i) {
                if (q && it.name.toLowerCase().indexOf(q) < 0 && String(it.cat).toLowerCase().indexOf(q) < 0) return;
                var c = it.cat || "Mes presets";
                if (!cats[c]) { cats[c] = []; order.push(c); }
                cats[c].push(i);
            });
            order.sort(function (a, b) { return a.localeCompare(b); });
            var found = 0; order.forEach(function (c) { found += cats[c].length; });
            $("fxCount").textContent = q ? found + " / " + lib.items.length : lib.items.length + " presets";
            if (!order.length) { box.innerHTML = '<div class="fx-empty">Aucun preset ne correspond à « ' + q.replace(/[<>&"]/g, "") + ' ».</div>'; return; }
            order.forEach(function (c) {
                var isClosed = !q && closed[c];
                var head = document.createElement("div"); head.className = "fx-cat-head";
                head.innerHTML = '<span class="arrow"></span><span class="t"></span>' + (delMode ? '<span class="all">(tout sélectionner)</span>' : '') + '<span class="count"></span>';
                head.querySelector(".arrow").textContent = isClosed ? "▸" : "▾";
                head.querySelector(".t").textContent = c;
                head.querySelector(".count").textContent = cats[c].length;
                var grid = document.createElement("div"); grid.className = "fx-grid" + (isClosed ? " closed" : "");
                head.addEventListener("click", function (e) {
                    if (delMode && e.target.classList.contains("all")) {
                        var all = cats[c].every(function (i) { return picked[lib.items[i].path]; });
                        cats[c].forEach(function (i) { if (all) delete picked[lib.items[i].path]; else picked[lib.items[i].path] = true; });
                        render(); return;
                    }
                    closed[c] = !closed[c];
                    try { localStorage.setItem("aura.fxClosed", JSON.stringify(closed)); } catch (x) {}
                    render();
                });
                cats[c].sort(function (a, b) { return lib.items[a].name.localeCompare(lib.items[b].name); }).forEach(function (i) {
                    var it = lib.items[i];
                    var b = document.createElement("button"); b.className = "btn fx-item" + (delMode && picked[it.path] ? " picked" : ""); b.title = it.name + "\n" + (it.data ? "Enregistré dans l'extension (" + it.data.effects.length + " effet(s))" : it.path);
                    var pos = q ? it.name.toLowerCase().indexOf(q) : -1;
                    var nm = document.createElement("span"); nm.className = "nm";
                    if (pos >= 0) {
                        nm.appendChild(document.createTextNode(it.name.slice(0, pos)));
                        var mk = document.createElement("mark"); mk.textContent = it.name.slice(pos, pos + q.length); nm.appendChild(mk);
                        nm.appendChild(document.createTextNode(it.name.slice(pos + q.length)));
                    } else nm.textContent = it.name;
                    b.appendChild(nm);
                    b.addEventListener("click", function () {
                        if (delMode) {
                            if (picked[it.path]) delete picked[it.path]; else picked[it.path] = true;
                            b.classList.toggle("picked", !!picked[it.path]);
                            updateDelBar();
                            return;
                        }
                        status("Application de « " + it.name + " »...");
                        if (it.data) host("fxApplyData", J(it.data), J(it.name)).then(function (r) { showResult(r); });
                        else host("fxApply", J(it.path)).then(function (r) { showResult(r); });
                    });
                    grid.appendChild(b);
                });
                box.appendChild(head); box.appendChild(grid);
            });
            updateDelBar();
        }
        function updateDelBar() {
            var n = Object.keys(picked).length;
            $("fxDelInfo").textContent = n ? n + " preset(s) sélectionné(s)" : "Clique sur les presets à supprimer";
            $("btnFxDelOk").disabled = !n;
            $("btnFxDelOk").textContent = n ? "Supprimer (" + n + ")" : "Supprimer";
        }
        function setDelMode(on) {
            delMode = on; picked = {};
            $("btnFxTrash").classList.toggle("on", on);
            $("fxDelBar").classList.toggle("hidden", !on);
            $("fxList").classList.toggle("deleting", on);
            render();
        }
        function init() {
            if (!fs) { $("fxList").innerHTML = '<div class="fx-empty">Cet onglet a besoin de Node.js.</div>'; return; }
            load(); render();
            $("fxSearch").addEventListener("input", render);
            $("fxSearch").addEventListener("keydown", function (e) {
                if (e.key === "Escape") { this.value = ""; render(); }
                if (e.key === "Enter") { var first = document.querySelector("#fxList .fx-item"); if (first && !delMode) first.click(); }
            });
            $("fxClear").onclick = function () { $("fxSearch").value = ""; render(); $("fxSearch").focus(); };
            $("btnFxTrash").onclick = function () { setDelMode(!delMode); };
            $("btnFxDelCancel").onclick = function () { setDelMode(false); };
            $("btnFxDelOk").onclick = function () {
                var n = Object.keys(picked).length;
                if (!n) return;
                modal("Supprimer " + n + " preset(s) de la liste ?\n(les fichiers .ffx restent sur ton PC ; les presets enregistrés dans l'extension sont supprimés pour de bon)").then(function (yes) {
                    if (!yes) return;
                    lib.items = lib.items.filter(function (x) { return !picked[x.path]; });
                    save(); setDelMode(false); status(n + " preset(s) supprimé(s) de la liste.");
                });
            };
            $("btnFxFiles").onclick = function () {
                host("fxPickFiles").then(function (r) {
                    var files = (r && r.ok && r.data) || [], added = 0;
                    files.forEach(function (f) {
                        if (lib.items.some(function (x) { return x.path.toLowerCase() === f.toLowerCase(); })) return;
                        lib.items.push({ name: nameOf(f), path: f, cat: "Mes presets" }); added++;
                    });
                    if (files.length) { save(); render(); status(added + " preset(s) ajouté(s)."); }
                });
            };
            $("btnFxSave").onclick = function () {
                host("fxCapture").then(function (r) {
                    if (!r.ok) { showResult(r); return; }
                    var d = r.data;
                    modal("Enregistrer les " + d.effects.length + " effet(s) de « " + d.name + " » comme preset.\n\nNom du preset :", { input: d.name }).then(function (v) {
                        var nm = (v && v.text !== undefined ? String(v.text) : (typeof v === "string" ? v : "")).trim();
                        if (!nm) return;
                        var ex = lib.items.filter(function (x) { return x.data && x.name.toLowerCase() === nm.toLowerCase(); })[0];
                        if (ex) { ex.data = { effects: d.effects }; }
                        else lib.items.push({ name: nm, path: "aura:" + Date.now().toString(36), cat: "Mes presets AuraScript", data: { effects: d.effects } });
                        save(); render();
                        status("Preset « " + nm + " » enregistré dans l'extension (" + d.effects.length + " effet(s)). Clique dessus pour l'appliquer sur les calques sélectionnés.");
                    });
                });
            };
            $("btnFxFolder").onclick = function () {
                host("fxPickFolder").then(function (r) {
                    if (!r || !r.ok || !r.data) return;
                    addFolder(r.data); save(); render();
                });
            };
            $("btnFxRefresh").onclick = function () {
                var n = 0;
                lib.items = lib.items.filter(function (x) { return x.data || fs.existsSync(x.path); });
                lib.folders.forEach(function (d) { if (fs.existsSync(d)) n += addFolder(d, true); });
                save(); render(); status("Liste mise à jour (" + n + " nouveau(x) preset(s)).");
            };
        }
        return { init: init };
    })();
    Fx.init();

    var Edge = (function () {
        var data = null, editId = null, delMode = false, picked = {}, last = null;
        function file() { return path.join(process.env.APPDATA || os.homedir(), "AuraScript", "edge-text.json"); }
        function load() {
            try { data = JSON.parse(fs.readFileSync(file(), "utf8")); } catch (e) { data = null; }
            if (!data || !Array.isArray(data.presets)) data = { presets: [] };
            var n = data.presets.length;
            data.presets = data.presets.filter(function (p) { return p && p.ffx; });
            if (n !== data.presets.length) save();
        }
        function save() {
            try { fs.mkdirSync(path.dirname(file()), { recursive: true }); fs.writeFileSync(file(), JSON.stringify(data, null, 1), "utf8"); }
            catch (e) { status("Impossible d'enregistrer les presets EDGE : " + e.message); }
        }
        function find(id) { for (var i = 0; i < data.presets.length; i++) if (data.presets[i].id === id) return data.presets[i]; return null; }
        function ffxList() {
            try { var d = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA || os.homedir(), "AuraScript", "fx-presets.json"), "utf8")); return (d.items || []).slice().sort(function (a, b) { return a.name.localeCompare(b.name); }); }
            catch (e) { return []; }
        }
        function base(f) { return path.basename(f || "").replace(/\.ffx$/i, ""); }

        function apply(p) {
            last = p.id; render();
            status("Application de « " + p.name + " »...");
            return host("edgeText", J({ name: p.name, ffx: p.ffx || "", videoKey: $("edVid").value, matteKey: $("edMat").value, precomp: $("edPrecomp").checked })).then(function (r) {
                setTimeout(function () { refreshLayers(true); }, 150);
                if (!r.ok && /Sélectionne d'abord la vid/.test(r.msg || "")) { status("Preset prêt. " + r.msg); return r; }
                return showResult(r);
            });
        }

        var busy = false;
        function fill(sel, first, items) {
            var keep = sel.value;
            sel.innerHTML = "";
            var o0 = document.createElement("option"); o0.value = ""; o0.textContent = first; sel.appendChild(o0);
            items.forEach(function (L) { var o = document.createElement("option"); o.value = L.key; o.textContent = L.index + ". " + L.name; sel.appendChild(o); });
            sel.value = [].some.call(sel.options, function (o) { return o.value === keep; }) ? keep : "";
        }
        var lastRefresh = 0;
        function refreshLayers(force) {
            if (busy) return;
            if (force !== true && Date.now() - lastRefresh < 2000) return;
            if (document.hidden) return;
            busy = true; lastRefresh = Date.now();
            host("edgeLayers").then(function (r) {
                busy = false;
                var ls = (r && r.ok && r.data && r.data.layers) || [];
                fill($("edVid"), "Vidéo sélectionnée", ls.filter(function (L) { return L.kind === "video"; }));
                fill($("edMat"), "Pas de cache", ls);
            }, function () { busy = false; });
        }

        function render() {
            var box = $("edList"); box.innerHTML = "";
            if (!data.presets.length) { box.innerHTML = '<div class="fx-empty">Aucun preset pour le moment. Clique sur « + » pour ajouter un de tes presets .ffx.</div>'; return; }
            data.presets.forEach(function (p) {
                var b = document.createElement("button");
                b.className = "btn ed-item" + (p.id === last ? " last" : "") + (delMode && picked[p.id] ? " picked" : "");
                b.title = p.name + "\nFichier : " + path.basename(p.ffx || "") + "\n\nClic : appliquer · Clic droit : modifier";
                var nm = document.createElement("span"); nm.className = "nm"; nm.textContent = p.name;
                var sub = document.createElement("span"); sub.className = "sub"; sub.textContent = base(p.ffx) + ".ffx";
                b.appendChild(nm); b.appendChild(sub);
                b.addEventListener("click", function () {
                    if (delMode) { if (picked[p.id]) delete picked[p.id]; else picked[p.id] = true; b.classList.toggle("picked", !!picked[p.id]); updDel(); return; }
                    apply(p);
                });
                b.addEventListener("contextmenu", function (e) { e.preventDefault(); if (!delMode) openForm(p); });
                box.appendChild(b);
            });
        }

        function openForm(p) {
            if (delMode) setDel(false);
            editId = p ? p.id : null;
            $("edFormTitle").textContent = p ? "Modifier « " + p.name + " »" : "Ajouter un preset";
            $("edSave").textContent = p ? "Enregistrer et appliquer" : "Ajouter et appliquer";
            $("edName").value = p ? p.name : "";
            var s = $("edFfx"); s.innerHTML = '<option value="">— choisis ton preset —</option>';
            ffxList().forEach(function (it) { var o = document.createElement("option"); o.value = it.path; o.textContent = it.name; s.appendChild(o); });
            if (p && p.ffx) addFfxOption(p.ffx);
            $("edForm").classList.remove("hidden");
            $("edAdd").classList.add("on");
        }
        function addFfxOption(f) {
            var s = $("edFfx");
            if (![].some.call(s.options, function (o) { return o.value === f; })) { var o = document.createElement("option"); o.value = f; o.textContent = base(f); s.appendChild(o); }
            s.value = f;
            if (!$("edName").value.replace(/\s/g, "")) $("edName").value = base(f);
        }
        function browse() {
            host("fxPickFiles").then(function (r) { if (r && r.ok && r.data && r.data.length) addFfxOption(r.data[0]); });
        }
        function closeForm() { $("edForm").classList.add("hidden"); $("edAdd").classList.remove("on"); editId = null; }
        function submit() {
            var ffx = $("edFfx").value;
            if (!ffx) { modal("Choisis d'abord ton preset .ffx (dans la liste ou avec « Parcourir… »).", { cancel: false }); return; }
            var name = $("edName").value.replace(/^\s+|\s+$/g, "") || base(ffx);
            var p = editId ? find(editId) : null;
            if (!p) { p = { id: "e" + Date.now().toString(36) }; data.presets.push(p); }
            p.name = name; p.ffx = ffx;
            delete p.text; delete p.matte; delete p.width; delete p.invert; delete p.blend;
            save(); closeForm(); render();
            apply(p);
        }

        function updDel() {
            var n = Object.keys(picked).length;
            $("edDelInfo").textContent = n ? n + " preset(s) sélectionné(s)" : "Clique sur les presets à supprimer";
            $("edDelOk").disabled = !n; $("edDelOk").textContent = n ? "Supprimer (" + n + ")" : "Supprimer";
        }
        function setDel(on) {
            delMode = on; picked = {};
            if (on) closeForm();
            $("edTrash").classList.toggle("on", on); $("edDelBar").classList.toggle("hidden", !on); $("edList").classList.toggle("deleting", on);
            updDel(); render();
        }

        function init() {
            if (!fs) { $("edList").innerHTML = '<div class="fx-empty">Cette fonction a besoin de Node.js.</div>'; return; }
            load(); render();
            $("edRefresh").onclick = function () { refreshLayers(true); };
            try { $("edPrecomp").checked = localStorage.getItem("aura.edPrecomp") === "1"; } catch (e) {}
            $("edPrecomp").onchange = function () { try { localStorage.setItem("aura.edPrecomp", this.checked ? "1" : "0"); } catch (e) {} };
            var tb = document.querySelector('.tab[data-page="intro"]'); if (tb) tb.addEventListener("click", function () { if (!window.__eco) refreshLayers(); });
            $("edAdd").onclick = function () { if (!$("edForm").classList.contains("hidden") && !editId) closeForm(); else openForm(null); };
            $("edCancel").onclick = closeForm;
            $("edSave").onclick = submit;
            $("edName").onkeydown = function (e) { if (e.key === "Enter") submit(); if (e.key === "Escape") closeForm(); };
            $("edBrowse").onclick = browse;
            $("edFfx").onchange = function () { if (this.value) addFfxOption(this.value); };
            $("edTrash").onclick = function () { setDel(!delMode); };
            $("edDelCancel").onclick = function () { setDel(false); };
            $("edDelOk").onclick = function () {
                var n = Object.keys(picked).length; if (!n) return;
                modal("Supprimer " + n + " preset(s) EDGE DETECT TEXT ?").then(function (yes) {
                    if (!yes) return;
                    data.presets = data.presets.filter(function (p) { return !picked[p.id]; });
                    save(); setDel(false); status(n + " preset(s) supprimé(s).");
                });
            };
        }
        return { init: init };
    })();
    Edge.init();

    var Picker = (function () {
        var hsv = [0, 0, 0], pop = $("picker"), sv = $("pkSV"), hue = $("pkHue"), hexIn = $("pkHex"), sw = $("solidSwatch");
        var PRESETS = ["#000000", "#FFFFFF", "#FF0000", "#FF7A00", "#FFD400", "#00C853", "#00B0FF", "#2962FF", "#AA00FF", "#FF4081"];
        function hsv2rgb(h, s, v) {
            function f(n) { var k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }
            return [f(5), f(3), f(1)].map(function (x) { return Math.round(x * 255); });
        }
        function rgb2hsv(r, g, b) {
            r /= 255; g /= 255; b /= 255;
            var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, h = 0;
            if (d) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
            return [h, mx ? d / mx : 0, mx];
        }
        function toHex(c) { return "#" + c.map(function (x) { return ("0" + x.toString(16)).slice(-2); }).join("").toUpperCase(); }
        function value() { return toHex(hsv2rgb(hsv[0], hsv[1], hsv[2])); }
        function setHex(h) {
            var m = /^#?([0-9a-f]{6})$/i.exec(String(h).trim());
            if (!m) return false;
            var n = parseInt(m[1], 16);
            var nh = rgb2hsv((n >> 16) & 255, (n >> 8) & 255, n & 255);
            if (nh[1] === 0 || nh[2] === 0) nh[0] = hsv[0];
            hsv = nh; save(); draw(); return true;
        }
        function save() { try { localStorage.setItem("aura.solid", value()); } catch (e) {} }
        function draw() {
            sw.style.background = value();
            if (document.activeElement !== hexIn) hexIn.value = value().slice(1);
            if (pop.classList.contains("hidden")) return;
            var f = fitCanvas(sv), g = f.g;
            var base = hsv2rgb(hsv[0], 1, 1);
            g.fillStyle = "rgb(" + base.join(",") + ")"; g.fillRect(0, 0, f.w, f.h);
            var gw = g.createLinearGradient(0, 0, f.w, 0); gw.addColorStop(0, "#fff"); gw.addColorStop(1, "rgba(255,255,255,0)");
            g.fillStyle = gw; g.fillRect(0, 0, f.w, f.h);
            var gb = g.createLinearGradient(0, 0, 0, f.h); gb.addColorStop(0, "rgba(0,0,0,0)"); gb.addColorStop(1, "#000");
            g.fillStyle = gb; g.fillRect(0, 0, f.w, f.h);
            var x = hsv[1] * f.w, y = (1 - hsv[2]) * f.h;
            g.lineWidth = 2; g.strokeStyle = hsv[2] > 0.6 ? "#000" : "#fff";
            g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.stroke();
            var h2 = fitCanvas(hue), gh = h2.g, gr = gh.createLinearGradient(0, 0, h2.w, 0);
            [0, 60, 120, 180, 240, 300, 360].forEach(function (d) { gr.addColorStop(d / 360, "hsl(" + d + ",100%,50%)"); });
            gh.clearRect(0, 0, h2.w, h2.h); gh.fillStyle = gr; gh.fillRect(0, 0, h2.w, h2.h);
            var hx = hsv[0] / 360 * h2.w;
            gh.lineWidth = 2; gh.strokeStyle = "#fff"; gh.beginPath(); gh.arc(Math.min(Math.max(hx, 6), h2.w - 6), h2.h / 2, 5, 0, Math.PI * 2); gh.stroke();
        }
        function dragOn(el, fn) {
            var on = false;
            function at(e) { var r = el.getBoundingClientRect(); fn(clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)); save(); draw(); }
            el.addEventListener("pointerdown", function (e) { on = true; el.setPointerCapture(e.pointerId); at(e); e.preventDefault(); });
            el.addEventListener("pointermove", function (e) { if (on) at(e); });
            el.addEventListener("pointerup", function (e) { on = false; try { el.releasePointerCapture(e.pointerId); } catch (x) {} });
        }
        dragOn(sv, function (x, y) { hsv[1] = x; hsv[2] = 1 - y; });
        dragOn(hue, function (x) { hsv[0] = x * 360; });
        PRESETS.forEach(function (c) {
            var b = document.createElement("button"); b.style.background = c; b.title = c;
            b.onclick = function () { setHex(c); };
            $("pkPresets").appendChild(b);
        });
        hexIn.addEventListener("input", function () { setHex(hexIn.value); });
        hexIn.addEventListener("keydown", function (e) { if (e.key === "Enter") close(); });
        function open() { pop.classList.remove("hidden"); requestAnimationFrame(draw); }
        function close() { pop.classList.add("hidden"); draw(); }
        sw.onclick = function (e) { e.stopPropagation(); if (pop.classList.contains("hidden")) open(); else close(); };
        $("pkOk").onclick = close;
        document.addEventListener("pointerdown", function (e) { if (!pop.classList.contains("hidden") && !pop.contains(e.target) && e.target !== sw) close(); });
        var saved = "#000000";
        try { saved = localStorage.getItem("aura.solid") || "#000000"; } catch (e) {}
        if (!setHex(saved)) setHex("#000000");
        return { value: value, close: close };
    })();

    var lyricsBox = $("lyrics");
    try { lyricsBox.value = localStorage.getItem("aura.lyrics") || ""; } catch (e) {}
    lyricsBox.addEventListener("input", function () { try { localStorage.setItem("aura.lyrics", lyricsBox.value); } catch (e) {} });

    function refreshPresets(selectIndex) {
        return host("presetsList").then(function (r) {
            var sel = $("preset");
            sel.innerHTML = "";
            var o = document.createElement("option"); o.value = "-1"; o.textContent = "Aucun preset"; sel.appendChild(o);
            var names = (r && r.ok && r.data) ? r.data : [];
            names.forEach(function (n, i) { var op = document.createElement("option"); op.value = String(i); op.textContent = n; sel.appendChild(op); });
            sel.value = (selectIndex !== undefined && selectIndex >= 0 && selectIndex < names.length) ? String(selectIndex) : "-1";
        });
    }
    function presetIndex() { return parseInt($("preset").value, 10); }

    $("btnPresetAdd").onclick = function () {
        host("presetsAdd").then(function (r) { showResult(r, true); if (r.ok) refreshPresets(r.data); });
    };
    $("btnPresetDel").onclick = function () {
        var idx = presetIndex();
        if (idx < 0) { modal("Choisis d'abord un preset dans la liste.", { cancel: false }); return; }
        var name = $("preset").options[$("preset").selectedIndex].textContent;
        modal("Retirer « " + name + " » de la liste ?\n(le fichier .ffx n'est pas supprimé)").then(function (yes) {
            if (!yes) return;
            host("presetsRemove", idx).then(function (r) { showResult(r); refreshPresets(idx - 1); });
        });
    };
    $("btnLyrics").onclick = function () {
        var size = parseFloat($("size").value);
        if (isNaN(size) || size <= 0) size = 150;
        host("createLyrics", J(lyricsBox.value), size, presetIndex()).then(function (r) { showResult(r); });
    };
    $("btnPresetApply").onclick = function () { host("presetApply", presetIndex()).then(function (r) { showResult(r); }); };
    $("btnUpper").onclick = function () { host("textCase", true).then(function (r) { showResult(r); }); };
    $("btnLower").onclick = function () { host("textCase", false).then(function (r) { showResult(r); }); };

    var MY_LIB = "Mes courbes";
    var lib = [];
    var cur = defaultCurve();
    var drag = null;

    function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
    function round4(v) { return Math.round(v * 10000) / 10000; }
    function newId() { return "c" + Date.now() + "_" + Math.floor(Math.random() * 1000000); }
    function defaultCurve() { return { id: null, name: "", lib: MY_LIB, keys: 2, segs: [[0.33, 0, 0.2, 1]], mid: [0.5, 1], end: 0 }; }
    function clone(c) { return JSON.parse(JSON.stringify(c)); }
    function mirrorBez(b) { return [round4(1 - b[2]), round4(1 - b[3]), round4(1 - b[0]), round4(1 - b[1])]; }
    function fixThree(c) {
        if (Math.abs(c.mid[1]) < 0.05) c.mid[1] = (c.mid[1] < 0) ? -0.05 : 0.05;
        if (Math.abs(c.end - c.mid[1]) < 0.05) c.end = (c.end < c.mid[1]) ? c.mid[1] - 0.05 : c.mid[1] + 0.05;
    }
    function bezToText(b) { return [round4(b[0]), round4(b[1]), round4(b[2]), round4(b[3])].join(", "); }
    function bezFromString(s) {
        var m = String(s).match(/(-?[\d.]+(?:e-?\d+)?)\s*,\s*(-?[\d.]+(?:e-?\d+)?)\s*,\s*(-?[\d.]+(?:e-?\d+)?)\s*,\s*(-?[\d.]+(?:e-?\d+)?)/i);
        return m ? [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])] : null;
    }
    function anchors(c) { return c.keys === 3 ? [[0, 0], [c.mid[0], c.mid[1]], [1, c.end]] : [[0, 0], [1, 1]]; }
    function segHandles(c, s) {
        var a = anchors(c), A = a[s], B = a[s + 1], b = c.segs[s];
        return [[A[0] + b[0] * (B[0] - A[0]), A[1] + b[1] * (B[1] - A[1])], [A[0] + b[2] * (B[0] - A[0]), A[1] + b[3] * (B[1] - A[1])]];
    }
    function cubic(p0, p1, p2, p3, t) {
        var u = 1 - t, a = u * u * u, b = 3 * u * u * t, cc = 3 * u * t * t, d = t * t * t;
        return [a * p0[0] + b * p1[0] + cc * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + cc * p2[1] + d * p3[1]];
    }

    var YMIN = -0.25, YMAX = 1.25;
    function mapper(w, h, pad) {
        return {
            x: function (v) { return pad + v * (w - 2 * pad); },
            y: function (v) { return h - pad - (v - YMIN) / (YMAX - YMIN) * (h - 2 * pad); },
            ux: function (px) { return (px - pad) / (w - 2 * pad); },
            uy: function (py) { return YMIN + (h - pad - py) / (h - 2 * pad) * (YMAX - YMIN); }
        };
    }

    function fitCanvas(cv) {
        var r = cv.getBoundingClientRect(), dpr = window.__eco ? 1 : (window.devicePixelRatio || 1);
        var w = Math.max(10, Math.round(r.width)), h = Math.max(10, Math.round(r.height));
        if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
        var g = cv.getContext("2d");
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        return { g: g, w: w, h: h };
    }

    function drawCurve(g, c, m, color, width, withHandles, handleColor) {
        var a = anchors(c);
        if (withHandles) {
            g.strokeStyle = handleColor; g.lineWidth = 1;
            for (var s = 0; s < c.segs.length; s++) {
                var h = segHandles(c, s);
                g.beginPath(); g.moveTo(m.x(a[s][0]), m.y(a[s][1])); g.lineTo(m.x(h[0][0]), m.y(h[0][1])); g.stroke();
                g.beginPath(); g.moveTo(m.x(a[s + 1][0]), m.y(a[s + 1][1])); g.lineTo(m.x(h[1][0]), m.y(h[1][1])); g.stroke();
            }
        }
        g.strokeStyle = color; g.lineWidth = width; g.lineJoin = "round";
        if (width >= 2 && window.__glowColor) { g.shadowColor = window.__glowColor; g.shadowBlur = 10; }
        g.beginPath();
        for (var s2 = 0; s2 < c.segs.length; s2++) {
            var hh = segHandles(c, s2);
            for (var i = 0; i <= 40; i++) {
                var p = cubic(a[s2], hh[0], hh[1], a[s2 + 1], i / 40);
                if (s2 === 0 && i === 0) g.moveTo(m.x(p[0]), m.y(p[1])); else g.lineTo(m.x(p[0]), m.y(p[1]));
            }
        }
        g.stroke();
        g.shadowBlur = 0;
    }

    function sq(g, x, y, r, color) { g.fillStyle = color; g.fillRect(Math.round(x - r), Math.round(y - r), 2 * r, 2 * r); }

    function drawEditor() {
        var cv = $("editor");
        if (!cv.offsetParent) return;
        var f = fitCanvas(cv), g = f.g, m = mapper(f.w, f.h, 14);
        g.clearRect(0, 0, f.w, f.h);
        g.strokeStyle = "#1e1e1e"; g.lineWidth = 1;
        for (var q = 0; q <= 4; q++) { g.beginPath(); g.moveTo(Math.round(m.x(q / 4)) + 0.5, m.y(YMIN)); g.lineTo(Math.round(m.x(q / 4)) + 0.5, m.y(YMAX)); g.stroke(); }
        g.strokeStyle = "#383838";
        [0, 1].forEach(function (v) { g.beginPath(); g.moveTo(m.x(0), Math.round(m.y(v)) + 0.5); g.lineTo(m.x(1), Math.round(m.y(v)) + 0.5); g.stroke(); });
        drawCurve(g, cur, m, "#f2f2f2", 2, true, "#727272");
        for (var s = 0; s < cur.segs.length; s++) {
            var h = segHandles(cur, s);
            sq(g, m.x(h[0][0]), m.y(h[0][1]), 4, "#cfcfcf");
            sq(g, m.x(h[1][0]), m.y(h[1][1]), 4, "#cfcfcf");
        }
        var a = anchors(cur);
        for (var k = 0; k < a.length; k++) {
            var movable = cur.keys === 3 && k > 0;
            sq(g, m.x(a[k][0]), m.y(a[k][1]), movable ? 5 : 4, movable ? "#ffffff" : "#9a9a9a");
        }
    }

    function targets(m) {
        var t = [];
        for (var s = 0; s < cur.segs.length; s++) {
            var h = segHandles(cur, s);
            t.push({ kind: "h1", seg: s, x: m.x(h[0][0]), y: m.y(h[0][1]) });
            t.push({ kind: "h2", seg: s, x: m.x(h[1][0]), y: m.y(h[1][1]) });
        }
        if (cur.keys === 3) {
            t.push({ kind: "mid", seg: 0, x: m.x(cur.mid[0]), y: m.y(cur.mid[1]) });
            t.push({ kind: "end", seg: 1, x: m.x(1), y: m.y(cur.end) });
        }
        return t;
    }

    function dragTo(target, px, py, m, straight) {
        var X = m.ux(px), Y = clamp(m.uy(py), YMIN - 0.5, YMAX + 0.5);
        if (target.kind === "mid") { cur.mid[0] = clamp(X, 0.05, 0.95); cur.mid[1] = clamp(Y, -1, 2); fixThree(cur); return; }
        if (target.kind === "end") { cur.end = clamp(Y, -1, 2); fixThree(cur); return; }
        var a = anchors(cur), A = a[target.seg], B = a[target.seg + 1];
        var nx = clamp((X - A[0]) / (B[0] - A[0]), 0, 1);
        var dy = B[1] - A[1];
        var ny = clamp(Math.abs(dy) > 0.0001 ? (Y - A[1]) / dy : 0, -3, 4);
        var b = cur.segs[target.seg];
        if (target.kind === "h1") { b[0] = round4(nx); b[1] = straight ? 0 : round4(ny); }
        else { b[2] = round4(nx); b[3] = straight ? 1 : round4(ny); }
    }

    (function editorEvents() {
        var cv = $("editor"), raf = 0;
        function local(e) { var r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top, r.width, r.height]; }
        cv.addEventListener("pointerdown", function (e) {
            var l = local(e), m = mapper(l[2], l[3], 14), best = null, bd = 12;
            targets(m).forEach(function (t) { var d = Math.hypot(t.x - l[0], t.y - l[1]); if (d < bd) { bd = d; best = t; } });
            if (!best) return;
            drag = best;
            cv.setPointerCapture(e.pointerId);
            e.preventDefault();
        });
        cv.addEventListener("pointermove", function (e) {
            if (!drag) return;
            var l = local(e);
            dragTo(drag, l[0], l[1], mapper(l[2], l[3], 14), e.shiftKey);
            if (!raf) raf = requestAnimationFrame(function () { raf = 0; drawEditor(); refreshFields(); });
        });
        function end(e) { if (!drag) return; drag = null; try { cv.releasePointerCapture(e.pointerId); } catch (x) {} drawEditor(); refreshFields(); }
        cv.addEventListener("pointerup", end);
        cv.addEventListener("pointercancel", end);
        var rzT = 0;
        window.addEventListener("resize", function () {
            requestAnimationFrame(drawEditor);
            clearTimeout(rzT); rzT = setTimeout(drawThumbs, 120);
        });
    })();

    function refreshFields() {
        $("seg1").value = bezToText(cur.segs[0]);
        $("seg2").value = cur.keys === 3 ? bezToText(cur.segs[1]) : "";
        $("seg2").disabled = cur.keys !== 3;
        $("keys2").classList.toggle("on", cur.keys === 2);
        $("keys3").classList.toggle("on", cur.keys === 3);
    }
    function readFields() {
        var b1 = bezFromString($("seg1").value);
        if (b1) cur.segs[0] = [clamp(b1[0], 0, 1), clamp(b1[1], -3, 4), clamp(b1[2], 0, 1), clamp(b1[3], -3, 4)];
        if (cur.keys === 3) {
            var b2 = bezFromString($("seg2").value);
            if (b2) cur.segs[1] = [clamp(b2[0], 0, 1), clamp(b2[1], -3, 4), clamp(b2[2], 0, 1), clamp(b2[3], -3, 4)];
        }
    }
    $("seg1").addEventListener("change", function () { readFields(); drawEditor(); refreshFields(); });
    $("seg2").addEventListener("change", function () { readFields(); drawEditor(); refreshFields(); });

    function setKeys(n) {
        if (cur.keys === n) return;
        if (n === 3) { cur.keys = 3; cur.mid = [0.5, 1]; cur.end = 0; cur.segs = [cur.segs[0], mirrorBez(cur.segs[0])]; }
        else { cur.keys = 2; cur.segs = [cur.segs[0]]; }
        drawEditor(); refreshFields();
    }
    $("keys2").onclick = function () { setKeys(2); };
    $("keys3").onclick = function () { setKeys(3); };

    function renderThumbs() {
        var box = $("thumbs");
        box.innerHTML = "";
        var groups = [[2, lib.filter(function (c) { return c.keys !== 3; })], [3, lib.filter(function (c) { return c.keys === 3; })]];
        groups.forEach(function (gr) {
            if (!gr[1].length) return;
            var h = document.createElement("div"); h.className = "thumb-group";
            h.textContent = gr[0] + " clés"; var n = document.createElement("span"); n.textContent = gr[1].length; h.appendChild(n);
            box.appendChild(h);
            gr[1].forEach(addThumb);
        });
        function addThumb(c) {
            var d = document.createElement("div");
            d.className = "thumb" + (cur.id && c.id === cur.id ? " sel" : "");
            d.title = c.name + (c.keys === 3 ? " (3 clés)" : "") + (c.lib && c.lib !== MY_LIB ? " · " + c.lib : "");
            var cv = document.createElement("canvas");
            var nm = document.createElement("div"); nm.className = "name"; nm.textContent = c.name;
            d.appendChild(cv); d.appendChild(nm);
            d.title += "\nClic droit ou double clic : renommer";
            function ren(e) {
                e.preventDefault();
                modal("Renommer la courbe « " + c.name + " » :", { input: c.name }).then(function (v) {
                    if (v === null || v === false || v === undefined) return;
                    v = String(v.text !== undefined ? v.text : v).trim();
                    if (!v || v === "true" || v === c.name) return;
                    var nc = clone(c); nc.name = v;
                    host("curveSave", J(nc)).then(function (r) { showResult(r); if (r.ok) { if (cur.id === c.id) cur.name = v; loadLib(cur.id || null); } });
                });
            }
            d.addEventListener("contextmenu", ren);
            d.addEventListener("dblclick", ren);
            d.addEventListener("click", function () {
                cur = clone(c);
                renderThumbs(); drawEditor(); refreshFields();
                status("Courbe « " + c.name + " » chargée.");
            });
            d._curve = c;
            box.appendChild(d);
        }
        requestAnimationFrame(drawThumbs);
        $("libCount").textContent = lib.length + " courbe(s)";
    }

    function drawThumbs() {
        var box = $("thumbs");
        if (!box.offsetParent) return;
        Array.prototype.forEach.call(box.children, function (d) {
            var cv = d.querySelector("canvas");
            if (!cv || !d._curve) return;
            var f = fitCanvas(cv), sel = d.classList.contains("sel");
            f.g.clearRect(0, 0, f.w, f.h);
            var dark = sel && !document.body.classList.contains("studio");
            drawCurve(f.g, d._curve, mapper(f.w, f.h, 5), dark ? "#111" : "#e8e8e8", 1.4, true, dark ? "#777" : "#555");
        });
    }

    function loadLib(selectId) {
        return host("curvesList").then(function (r) {
            lib = (r && r.ok && r.data) ? r.data : [];
            try { Valo.curves(); } catch (eV) {}
            if (selectId) { for (var i = 0; i < lib.length; i++) if (lib[i].id === selectId) { cur = clone(lib[i]); break; } }
            renderThumbs(); drawEditor(); refreshFields();
        });
    }

    $("btnNew").onclick = function () { cur = defaultCurve(); renderThumbs(); drawEditor(); refreshFields(); status("Nouvelle courbe : dessine-la puis clique sur Enregistrer."); };
    $("btnDelete").onclick = function () {
        if (!cur.id) { modal("Clique d'abord sur une vignette de courbe.", { cancel: false }); return; }
        modal("Supprimer la courbe « " + cur.name + " » ?").then(function (yes) {
            if (!yes) return;
            host("curveDelete", J(cur.id)).then(function (r) { showResult(r); cur = defaultCurve(); loadLib(); });
        });
    };
    $("btnImport").onclick = function () { host("curveImportFlow").then(function (r) { showResult(r, true); if (r.ok) loadLib(cur.id); }); };
    $("btnRead").onclick = function () {
        host("curveRead").then(function (r) {
            showResult(r);
            if (r.ok && r.data) { cur = r.data; cur.id = null; renderThumbs(); drawEditor(); refreshFields(); }
        });
    };
    $("btnApplyCurve").onclick = function () { readFields(); host("curveApply", J(cur)).then(function (r) { showResult(r); }); };
    $("btnReset").onclick = function () {
        var keep = cur;
        cur = defaultCurve(); cur.id = keep.id; cur.name = keep.name; cur.lib = keep.lib;
        if (keep.keys === 3) { cur.keys = 3; cur.segs = [[0.33, 0, 0.2, 1], [0.8, 0, 0.67, 1]]; }
        drawEditor(); refreshFields();
    };
    $("btnSave").onclick = function () {
        readFields();
        modal("Nom de la courbe :", { input: cur.name || "" }).then(function (name) {
            if (name === null) return;
            name = String(name).trim();
            if (!name) { modal("Donne un nom à ta courbe.", { cancel: false }); return; }
            cur.name = name;
            if (!cur.id) cur.id = newId();
            if (!cur.lib) cur.lib = MY_LIB;
            host("curveSave", J(cur)).then(function (r) { showResult(r); if (r.ok) loadLib(r.data ? r.data.id : cur.id); });
        });
    };

    var Detect = (function () {
        var L = window.LyricsCore;
        var BIN_URL = "https://github.com/ggml-org/whisper.cpp/releases/download/v1.9.2/whisper-bin-x64.zip";
        var FF_URLS = ["https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-n9.0-latest-win64-lgpl-shared-9.0.zip",
                       "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-lgpl-shared.zip"];
        var HF = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/";
        var MODELS = {
            faible: { name: "ggml-base-q5_1.bin", size: 59707625, min: 50000000, dtw: "base", mb: 60, args: ["-bo", "1"], pre: false },
            moyen: { name: "ggml-small-q5_1.bin", size: 190085487, min: 180000000, dtw: "small", mb: 190, args: ["-bs", "5", "-bo", "5"], pre: true },
            fort: { name: "ggml-large-v3-turbo-q5_0.bin", size: 574041195, min: 540000000, dtw: "large.v3.turbo", mb: 575, args: ["-bs", "8", "-bo", "8", "-et", "2.8", "-lpt", "-1.2"], pre: true }
        };
        var LANGS = { fr: "Paroles de chanson en francais.", en: "Song lyrics in English.", ko: "", pt: "Letra de musica em portugues do Brasil.", es: "Letra de cancion en espanol." };
        function qual() { var v = ($("detQual") || {}).value; return MODELS[v] ? v : "moyen"; }
        function lang() { var v = String(($("detLang") || {}).value || ""); return v && v.split("+").every(function (x) { return LANGS.hasOwnProperty(x); }) ? v : "fr"; }
        var MODEL = MODELS.moyen;
        var running = null;

        function whDir() { return path.join(process.env.APPDATA || os.homedir(), "AuraScript", "whisper"); }
        function exists(p) { try { fs.accessSync(p); return true; } catch (e) { return false; } }
        function findFile(dir, re, depth) {
            if (!exists(dir) || depth > 4) return null;
            var items = fs.readdirSync(dir, { withFileTypes: true }), i;
            for (i = 0; i < items.length; i++) if (items[i].isFile() && re.test(items[i].name)) return path.join(dir, items[i].name);
            for (i = 0; i < items.length; i++) if (items[i].isDirectory()) { var r = findFile(path.join(dir, items[i].name), re, depth + 1); if (r) return r; }
            return null;
        }
        function whisperExe() { return findFile(path.join(whDir(), "bin"), /^whisper-cli\.exe$/i, 0); }
        function ffmpegExe() { return findFile(path.join(whDir(), "ffmpeg"), /^ffmpeg\.exe$/i, 0); }
        function modelOk() { MODEL = MODELS[qual()]; try { return fs.statSync(path.join(whDir(), MODEL.name)).size > MODEL.min; } catch (e) { return false; } }

        function lowPriority(pid) {
            try { os.setPriority(pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) {}
        }

        function run(exe, args, opts, onErr) {
            return new Promise(function (resolve) {
                var p;
                try { p = cp.spawn(exe, args, { cwd: opts.cwd, windowsHide: true }); }
                catch (e) { resolve({ code: -1, err: String(e) }); return; }
                if (running) running.procs.push(p);
                lowPriority(p.pid);
                var errTxt = "";
                p.stderr && p.stderr.on("data", function (d) { var s = d.toString(); errTxt += s; if (errTxt.length > 20000) errTxt = errTxt.slice(-10000); if (onErr) onErr(s); });
                p.stdout && p.stdout.on("data", function () {});
                p.on("error", function (e) { resolve({ code: -1, err: String(e) }); });
                p.on("close", function (code) { resolve({ code: code, err: errTxt }); });
            });
        }

        function download(urls, dest, label, expected) {
            if (typeof urls === "string") urls = [urls];
            var i = 0;
            function tryNext() {
                if (i >= urls.length) return Promise.resolve(false);
                var url = urls[i++];
                try { if (exists(dest)) fs.unlinkSync(dest); } catch (e) {}
                var timer = setInterval(function () {
                    try {
                        var sz = fs.statSync(dest).size;
                        status(label + (expected ? " : " + Math.min(99, Math.floor(sz / expected * 100)) + " %" : " : " + Math.round(sz / 1e6) + " Mo") + " (une seule fois)");
                    } catch (e) {}
                }, 500);
                return run("curl.exe", ["-s", "-L", "--fail", "-o", dest, url], { cwd: whDir() }).then(function (r) {
                    clearInterval(timer);
                    if (running && running.cancelled) return false;
                    return r.code === 0 ? true : tryNext();
                });
            }
            return tryNext();
        }

        function rmrf(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) { try { fs.rmdirSync(p, { recursive: true }); } catch (e2) {} } }

        function cleanup() {
            var exe = whisperExe();
            if (exe) fs.readdirSync(path.dirname(exe)).forEach(function (n) { if (!/^(whisper-cli\.exe|whisper\.dll|ggml[\w\-]*\.dll)$/i.test(n)) rmrf(path.join(path.dirname(exe), n)); });
            var ff = ffmpegExe();
            if (ff) {
                ["ffplay.exe", "ffprobe.exe"].forEach(function (n) { rmrf(path.join(path.dirname(ff), n)); });
                ["doc", "include", "lib", "presets"].forEach(function (n) { rmrf(path.join(path.dirname(path.dirname(ff)), n)); });
            }
        }

        function install() {
            var dir = whDir();
            fs.mkdirSync(dir, { recursive: true });
            var chain = Promise.resolve(true);
            if (!whisperExe()) {
                chain = chain.then(function (ok) {
                    if (!ok) return false;
                    var zip = path.join(dir, "whisper-bin.zip");
                    return download(BIN_URL, zip, "Téléchargement du moteur").then(function (ok2) {
                        if (!ok2) return false;
                        fs.mkdirSync(path.join(dir, "bin"), { recursive: true });
                        return run("tar", ["-xf", zip, "-C", path.join(dir, "bin")], { cwd: dir }).then(function (r) { rmrf(zip); return r.code === 0; });
                    });
                });
            }
            if (!ffmpegExe()) {
                chain = chain.then(function (ok) {
                    if (!ok) return false;
                    var zip = path.join(dir, "ffmpeg.zip");
                    return download(FF_URLS, zip, "Téléchargement de l'outil d'analyse du son").then(function (ok2) {
                        if (!ok2) return false;
                        fs.mkdirSync(path.join(dir, "ffmpeg"), { recursive: true });
                        return run("tar", ["-xf", zip, "-C", path.join(dir, "ffmpeg")], { cwd: dir }).then(function (r) { rmrf(zip); return r.code === 0; });
                    });
                });
            }
            if (!modelOk()) {
                chain = chain.then(function (ok) {
                    if (!ok) return false;
                    var part = path.join(dir, "model.part");
                    return download(HF + MODEL.name, part, "Téléchargement du modèle IA (" + qual() + ")", MODEL.size).then(function (ok2) {
                        if (!ok2) return false;
                        fs.renameSync(part, path.join(dir, MODEL.name));
                        return true;
                    });
                });
            }
            return chain.then(function (ok) { if (ok) cleanup(); return ok; });
        }

        function setButton(on) { $("btnDetect").textContent = on ? "Annuler l'analyse" : "Détecter les paroles de la musique"; }

        function stop(msg) {
            if (running) {
                running.cancelled = true;
                running.procs.forEach(function (p) { try { p.kill(); } catch (e) {} });
            }
            running = null;
            setButton(false);
            if (msg) status(msg);
        }

        function start() {
            if (running) { stop("Analyse annulée."); return; }
            if (!fs || !cp) { modal("Cette fonction a besoin de Node.js, qui n'est pas disponible dans ce panneau.", { cancel: false }); return; }
            if (process.platform !== "win32") { modal("La détection des paroles fonctionne pour l'instant sur Windows.", { cancel: false }); return; }
            var hint = lyricsBox.value;
            host("audioLayer").then(function (r) {
                if (!r.ok) { showResult(r); return; }
                var info = r.data;
                var userW = String(hint || "").split(/\s+/).map(L.trim).filter(Boolean);
                // paroles collées : calage précis direct (modèle d'alignement), sinon l'IA qui écoute
                if (userW.length) { precise(info, userW, function () { whisperFlow(info, hint); }); return; }
                whisperFlow(info, hint);
            });
        }

        function whisperFlow(info, hint) {
            if (!/\.(mp3|wav|flac|ogg)$/i.test(info.fileName)) {
                modal("Format non pris en charge : " + info.fileName + "\n\nUtilise un fichier MP3, WAV, FLAC ou OGG.", { cancel: false });
                return;
            }
            var need = !whisperExe() || !ffmpegExe() || !modelOk();
            var ask = need ? modal("AuraScript va télécharger ce qu'il faut pour la détection " + qual() + " (environ " + (MODEL.mb + (whisperExe() ? 0 : 40) + (ffmpegExe() ? 0 : 60)) + " Mo, une seule fois).\n\nContinuer ?") : Promise.resolve(true);
            ask.then(function (yes) {
                if (!yes) return;
                running = { procs: [], cancelled: false };
                setButton(true);
                var p = need ? install() : Promise.resolve(true);
                p.then(function (ok) {
                    if (!running || running.cancelled) return;
                    if (!ok) { stop(); modal("Le téléchargement a échoué. Vérifie ta connexion internet puis réessaie.", { cancel: false }); return; }
                    analyse(info, hint);
                });
            });
        }

        // ---------- moteur de calage précis (modèle d'alignement MMS, une seule fois ~310 Mo) ----------
        var ALIGN_V = "1.31.1", alignSess = null;
        function alignDir() { return path.join(process.env.APPDATA || os.homedir(), "AuraScript", "align"); }
        function alignFiles() {
            var u = "https://unpkg.com/onnxruntime-node@" + ALIGN_V + "/", c = "https://unpkg.com/onnxruntime-common@" + ALIGN_V + "/", out = [];
            ["package.json", "dist/index.js", "dist/backend.js", "dist/binding.js", "dist/version.js", "bin/napi-v6/win32/x64/onnxruntime_binding.node", "bin/napi-v6/win32/x64/onnxruntime.dll", "bin/napi-v6/win32/x64/DirectML.dll", "bin/napi-v6/win32/x64/dxcompiler.dll"].forEach(function (f) { out.push([u + f, "node_modules/onnxruntime-node/" + f]); });
            var cj = ["backend-impl", "backend", "env-impl", "env", "index", "inference-session-impl", "inference-session", "lora-adapter-impl", "lora-adapter", "onnx-model", "onnx-value", "tensor-conversion-impl", "tensor-conversion", "tensor-factory-impl", "tensor-factory", "tensor-impl-type-mapping", "tensor-impl", "tensor-utils-impl", "tensor-utils", "tensor", "trace", "type-helper", "version"].map(function (n) { return "dist/cjs/" + n + ".js"; });
            ["package.json", "dist/cjs/package.json"].concat(cj).forEach(function (f) { out.push([c + f, "node_modules/onnxruntime-common/" + f]); });
            out.push(["https://huggingface.co/onnx-community/mms-300m-1130-forced-aligner-ONNX/resolve/main/onnx/model_q4.onnx", "model_q4.onnx"]);
            return out;
        }
        function alignReady() {
            return alignFiles().every(function (f) { try { var st = fs.statSync(path.join(alignDir(), f[1])); return st.size > (f[1] === "model_q4.onnx" ? 200000000 : 10); } catch (e) { return false; } });
        }
        function alignLog(m) { try { fs.appendFileSync(path.join(alignDir(), "log.txt"), new Date().toISOString() + " " + m + "\n"); } catch (e) {} }
        function ensureAligner() {
            if (alignReady()) return Promise.resolve(true);
            return modal("Pour caler chaque mot au centième de seconde, AuraScript va télécharger le moteur de calage précis (environ 310 Mo, une seule fois).\n\nContinuer ?").then(function (yes) {
                if (!yes) return false;
                var list = alignFiles(), i = 0;
                function next() {
                    if (!running || running.cancelled) return Promise.resolve(false);
                    if (i >= list.length) return Promise.resolve(alignReady());
                    var f = list[i++], dest = path.join(alignDir(), f[1]);
                    try { var st = fs.statSync(dest); if (st.size > (f[1] === "model_q4.onnx" ? 200000000 : 10)) return next(); } catch (e) {}
                    fs.mkdirSync(path.dirname(dest), { recursive: true });
                    status("Téléchargement du moteur de calage précis (" + i + "/" + list.length + ")" + (f[1] === "model_q4.onnx" ? " — gros fichier, patience..." : "..."));
                    return run("curl.exe", ["-s", "-L", "--fail", "--retry", "3", "-o", dest + ".part", f[0]], { cwd: alignDir() }).then(function (r) {
                        if (r.code !== 0) { alignLog("download fail " + f[0] + " " + r.code); return false; }
                        try { fs.renameSync(dest + ".part", dest); } catch (e) { return false; }
                        return next();
                    });
                }
                fs.mkdirSync(alignDir(), { recursive: true });
                return next();
            });
        }
        function getSession() {
            if (alignSess) return alignSess;
            alignSess = new Promise(function (res) { setTimeout(res, 30); }).then(function () {
                var ort = nodeRequire(path.join(alignDir(), "node_modules", "onnxruntime-node", "dist", "index.js"));
                return ort.InferenceSession.create(path.join(alignDir(), "model_q4.onnx"), { executionProviders: ["cpu"], graphOptimizationLevel: "all" }).then(function (sess) { return { ort: ort, sess: sess }; });
            });
            alignSess.catch(function (e) { alignLog("load " + (e && (e.stack || e.message) || e)); alignSess = null; });
            return alignSess;
        }
        // mots -> heures exactes (en temps du calque) en écoutant [a0, a1]
        function alignRun(file, words, a0, a1, job) {
            var ff = ffmpegExe(), raw = path.join(job, "mono.f32");
            return run(ff, ["-hide_banner", "-loglevel", "error", "-y", "-ss", String(a0), "-t", String(a1 - a0), "-i", file, "-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", raw], { cwd: job }).then(function (r) {
                if (r.code !== 0 || !exists(raw)) throw new Error("Impossible de lire le son.");
                var b = fs.readFileSync(raw), x = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3))), n = x.length, i, mu = 0, sd = 0;
                for (i = 0; i < n; i++) mu += x[i];
                mu /= Math.max(1, n);
                for (i = 0; i < n; i++) { x[i] -= mu; sd += x[i] * x[i]; }
                sd = Math.sqrt(sd / Math.max(1, n)) + 1e-7;
                for (i = 0; i < n; i++) x[i] /= sd;
                status("Calage précis de " + words.length + " mot(s) sur la voix...");
                return getSession().then(function (o) {
                    var feeds = {}; feeds[o.sess.inputNames[0]] = new o.ort.Tensor("float32", x, [1, n]);
                    return o.sess.run(feeds).then(function (out) {
                        var lg = out[o.sess.outputNames[0]], T = lg.dims[1], V = lg.dims[2], step = n / 16000 / T;
                        var al = L.ctcAlign(lg.data, T, V, words), res = [], k;
                        for (k = 0; k < words.length; k++) res.push(al[k] ? a0 + al[k].s * step : null);
                        // mots sans lettre (signes, chiffres) : placés entre leurs voisins
                        for (k = 0; k < res.length; k++) if (res[k] === null) {
                            var pk = k - 1, nk = k + 1;
                            while (nk < res.length && res[nk] === null) nk++;
                            var t0 = pk >= 0 ? res[pk] : a0, t1 = nk < res.length ? res[nk] : a1;
                            res[k] = t0 + (t1 - t0) * (k - pk) / (nk - pk);
                        }
                        alignLog("ok " + words.length + " mots, " + (n / 16000).toFixed(1) + " s");
                        return res;
                    });
                });
            });
        }
        // paroles collées -> marqueurs précis ; fallback() si le moteur n'est pas dispo
        function precise(info, userW, fallback) {
            running = { procs: [], cancelled: false };
            setButton(true);
            var job = path.join(whDir(), "precise");
            try { rmrf(job); fs.mkdirSync(job, { recursive: true }); } catch (e) {}
            (window.__getFF ? window.__getFF() : Promise.resolve()).then(function () {
                if (!ffmpegExe()) throw new Error("ffmpeg");
                return ensureAligner();
            }).then(function (ok) {
                if (!running || running.cancelled) return;
                if (!ok) { stop(); fallback(); return; }
                var a0 = Math.max(0, info.srcIn - 0.3), a1 = info.srcOut + 0.3;
                return alignRun(info.path, userW, a0, a1, job).then(function (times) {
                    if (!running || running.cancelled) return;
                    placePrecise(info, userW, times, " calés au centième sur la voix.");
                });
            }).catch(function (e) {
                alignLog("precise " + (e && (e.stack || e.message) || e));
                if (!running || running.cancelled) return;
                stop("Calage précis indisponible, détection par l'IA à la place...");
                fallback();
            });
        }
        function placePrecise(info, words, times, msg, setBox) {
            var plain = [], prev = -1;
            for (var i = 0; i < words.length; i++) {
                var t = Math.max(info.srcIn, Math.min(info.srcOut - 0.02, times[i]));
                if (t <= prev + 0.02) t = prev + 0.02;
                prev = t;
                plain.push({ t: t, w: words[i] });
            }
            var ask = info.markers > 0 ? modal("La musique a déjà " + info.markers + " marqueur(s).\nLes remplacer par les mots ?") : Promise.resolve(false);
            return ask.then(function (replace) {
                return host("placeMarkers", info.compId, info.layerIndex, J(plain), !!replace).then(function (r) {
                    if (!r.ok) { stop(); showResult(r); return; }
                    if (setBox) { lyricsBox.value = words.join(" "); try { localStorage.setItem("aura.lyrics", lyricsBox.value); } catch (e) {} }
                    stop(r.data + " marqueur(s)" + msg + " Clique sur « Créer les paroles ».");
                });
            });
        }

        // Décode le passage en stéréo 16 kHz (pour analyser la voix nous-mêmes, sans rien télécharger)
        function decodeStereo(audio, job, a0, dur) {
            var ff = ffmpegExe(), raw = path.join(job, "stereo.raw");
            if (!ff) return Promise.resolve(null);
            return run(ff, ["-hide_banner", "-loglevel", "error", "-y", "-ss", String(a0), "-t", String(dur), "-i", audio, "-ac", "2", "-ar", "16000", "-f", "s16le", raw], { cwd: job }).then(function (r) {
                if (r.code !== 0 || !exists(raw)) return null;
                var b = fs.readFileSync(raw);
                if (b.length < 6400) return null;
                return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~1)));
            }, function () { return null; });
        }

        function analyse(info, hint) {
            var dir = whDir(), job = path.join(dir, "job");
            rmrf(job);
            fs.mkdirSync(job, { recursive: true });
            var ext = (info.fileName.match(/\.(\w+)$/) || [, "mp3"])[1].toLowerCase();
            var audio = path.join(job, "audio." + ext);
            try { fs.copyFileSync(info.path, audio); } catch (e) { audio = info.path; }

            var a0 = Math.max(0, info.srcIn - 3), dur = info.srcOut + 1 - a0;
            var threads = Math.max(2, Math.min(8, Math.floor((os.cpus() || []).length / 2) || 4));
            MODEL = MODELS[qual()];
            var lg = lang(), src = audio, cut = false, ons = [];
            status("Isolation de la voix...");
            decodeStereo(audio, job, a0, dur).then(function (pcm) {
                if (!running || running.cancelled) return;
                if (pcm) {
                    try {
                        ons = L.voiceOnsets(pcm, 16000, a0);
                        fs.writeFileSync(path.join(job, "onsets.json"), JSON.stringify(ons));
                        fs.writeFileSync(path.join(job, "voice.wav"), L.wavBytes(L.isolateVoice(pcm, 16000), 16000));
                        src = path.join(job, "voice.wav"); cut = true;
                    } catch (eV) { ons = []; }
                }
                var langs = lg.split("+"), outs = [], li = 0;
                var t0 = Date.now(), pct = 0;
                var tick = setInterval(function () {
                    status("Analyse de la musique en cours" + (langs.length > 1 ? " (" + Math.min(li + 1, langs.length) + "/" + langs.length + ")" : "") + "... " + Math.round((Date.now() - t0) / 1000) + " s" + (pct > 0 && pct < 100 ? " (" + pct + " %)" : "") + " — After Effects reste utilisable");
                }, 500);
                var exe = whisperExe(), lastErr = "";
                function rel(p) { var r = path.relative(job, p); return (r && r.indexOf("..") !== 0 && !path.isAbsolute(r)) ? r : p; }
                function pass() {
                    if (!running || running.cancelled) return Promise.resolve(false);
                    if (li >= langs.length) return Promise.resolve(true);
                    var l = langs[li], of = "out_" + l;
                    // arguments dans un fichier UTF-8 : les paroles passent en entier (coréen, accents...)
                    var args = ["-m", path.join("..", MODEL.name), "-f", rel(src), "-l", l, "-t", String(threads),
                        "-ml", "1", "-sow", "-ojf", "-pp", "-sns", "-dtw", MODEL.dtw, "-nfa", "-of", of].concat(MODEL.args);
                    if (!cut) { if (a0 > 0) args.push("-ot", String(Math.round(a0 * 1000))); args.push("-d", String(Math.round(dur * 1000))); }
                    var prompt = L.promptFromLyrics(hint) || LANGS[l];
                    if (prompt) args.push("--prompt", prompt);
                    fs.writeFileSync(path.join(job, "args_" + l + ".txt"), args.join("\n"), "utf8");
                    pct = 0;
                    return run(exe, ["@args_" + l + ".txt"], { cwd: job }, function (s) {
                        var m, re = /progress\s*=\s*(\d+)\s*%/g;
                        while ((m = re.exec(s)) !== null) pct = parseInt(m[1], 10);
                    }).then(function (r) {
                        var oj = path.join(job, of + ".json");
                        if (exists(oj)) outs.push(oj); else lastErr = String(r.err || "");
                        li++;
                        return pass();
                    });
                }
                pass().then(function (go) {
                    clearInterval(tick);
                    if (!go || !running || running.cancelled) return;
                    if (!outs.length) { stop(); modal("L'analyse a échoué.\n\n" + lastErr.slice(-400), { cancel: false }); return; }
                    finish(info, hint, outs, ons, cut ? a0 : 0);
                });
            });
        }

        function finish(info, hint, outs, ons, off) {
            var passes = outs.map(function (f) { return L.readWhisperWords(fs.readFileSync(f, "utf8"), off); });
            var heard = L.mergeWords(passes);
            var userWords = String(hint || "").split(/\s+/).map(L.trim).filter(Boolean);
            var words, aligned = false, matched = 0;
            if (userWords.length) {
                var al = L.alignWords(userWords, passes, ons, info.srcIn, info.srcOut);
                words = al.words; aligned = true; matched = al.matched;
            } else {
                var hw = heard.filter(function (w) { return w.t >= info.srcIn - 0.05 && w.t < info.srcOut; });
                if (!hw.length) { stop(); modal("Aucune parole reconnue dans la partie gardée de la musique.\n\nAstuce : colle les paroles dans la zone Lyrics, l'IA s'en servira pour caler chaque mot.", { cancel: false }); return; }
                words = L.alignWords(hw.map(function (w) { return w.w; }), hw, ons, info.srcIn, info.srcOut).words;
            }
            var plain = words.map(function (w) { return { t: w.t, w: w.w }; });

            var ask = info.markers > 0 ? modal("La musique a déjà " + info.markers + " marqueur(s).\nLes remplacer par les mots détectés ?") : Promise.resolve(false);
            ask.then(function (replace) {
                host("placeMarkers", info.compId, info.layerIndex, J(plain), !!replace).then(function (r) {
                    if (!r.ok) { stop(); showResult(r); return; }
                    if (!aligned) { lyricsBox.value = plain.map(function (w) { return w.w; }).join(" "); try { localStorage.setItem("aura.lyrics", lyricsBox.value); } catch (e) {} }
                    stop(aligned
                        ? r.data + " marqueur(s) posé(s) : " + matched + "/" + userWords.length + " mot(s) entendus par l'IA, tous calés sur la voix. Clique sur « Créer les paroles »."
                        : r.data + " mot(s) détecté(s) et calés sur la voix. Corrige les mots si besoin puis clique sur « Créer les paroles ».");
                });
            });
        }

        // ---------- paroles officielles synchronisées ----------
        var fullFile = null;
        function slug(t) { return String(t).toLowerCase().replace(/[^a-z0-9ㄱ-힣]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "song"; }
        function decodeMono(file, a0, dur, out) {
            var ff = ffmpegExe(), args = ["-hide_banner", "-loglevel", "error", "-y"];
            if (a0 !== null) args.push("-ss", String(a0), "-t", String(dur));
            args.push("-i", file, "-vn", "-ac", "1", "-ar", "8000", "-f", "s16le", out);
            return run(ff, args, { cwd: path.dirname(out) }).then(function (r) {
                if (r.code !== 0 || !exists(out)) return null;
                var b = fs.readFileSync(out);
                return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~1)));
            });
        }
        function lrcSearch(q) {
            return nodeGet("https://lrclib.net/api/search?q=" + encodeURIComponent(q), 0, { "User-Agent": "AuraScript (github.com/auragpro/AuraScript)" })
                .then(function (t) { var a = JSON.parse(t); return (a instanceof Array ? a : []).filter(function (x) { return x && x.syncedLyrics; }); }, function () { return []; });
        }
        function ytdlpExe() {
            var d = path.join(process.env.APPDATA || os.homedir(), "AuraScript", "tools"), exe = path.join(d, "yt-dlp.exe");
            fs.mkdirSync(d, { recursive: true });
            try { if (fs.statSync(exe).size > 1000000) return Promise.resolve(exe); } catch (e) {}
            status("Téléchargement de l'outil yt-dlp (une seule fois)...");
            return run("curl.exe", ["-s", "-L", "--fail", "-o", exe + ".part", "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe"], { cwd: d }).then(function (r) {
                if (r.code !== 0) return null;
                fs.renameSync(exe + ".part", exe);
                return exe;
            });
        }
        function fetchSong(q, dur, dir) {
            var name = slug(q) + (dur ? "_" + Math.round(dur) : "");
            var have = fs.readdirSync(dir).filter(function (n) { return n.indexOf(name + ".") === 0 && !/\.part$/.test(n); })[0];
            if (have) return Promise.resolve(path.join(dir, have));
            return ytdlpExe().then(function (exe) {
                if (!exe) return null;
                status("Recherche du morceau complet sur YouTube...");
                var args = ["--no-playlist", "--no-part", "-f", "ba/b", "--max-downloads", "1", "-o", path.join(dir, name + ".%(ext)s")];
                if (dur) args.push("--match-filters", "duration>=" + Math.floor(dur - 3) + " & duration<=" + Math.ceil(dur + 3));
                args.push((dur ? "ytsearch8:" : "ytsearch1:") + q + " audio");
                return run(exe, args, { cwd: dir }).then(function () {
                    var f = fs.readdirSync(dir).filter(function (n) { return n.indexOf(name + ".") === 0 && !/\.part$/.test(n); })[0];
                    return f ? path.join(dir, f) : null;
                });
            });
        }
        function pickFull() {
            var r = null;
            try { r = window.cep.fs.showOpenDialogEx(false, false, "Choisis le morceau complet (MP3 ou vidéo)", null, ["mp3", "wav", "m4a", "flac", "ogg", "aac", "mp4", "mov", "mkv", "webm"]); } catch (e) {}
            var f = r && r.data && r.data[0];
            if (!f) return;
            fullFile = f;
            var lb = $("syncFileName"); if (lb) lb.textContent = "Morceau complet : " + path.basename(f);
        }
        function sync() {
            if (running) return;
            if (!fs || !cp) { modal("Cette fonction a besoin de Node.js, qui n'est pas disponible dans ce panneau.", { cancel: false }); return; }
            if (process.platform !== "win32") { modal("Cette fonction marche pour l'instant sur Windows.", { cancel: false }); return; }
            var hint = lyricsBox.value;
            host("audioLayer").then(function (r) {
                if (!r.ok) { showResult(r); return; }
                var info = r.data;
                var q = L.trim(($("songTitle") || {}).value || "") || info.fileName.replace(/\.[^.]+$/, "").replace(/[_\-]+/g, " ");
                running = { procs: [], cancelled: false };
                $("btnSync").textContent = "Annuler";
                var dir = path.join(whDir(), "songs"), job = path.join(whDir(), "sync");
                fs.mkdirSync(dir, { recursive: true }); rmrf(job); fs.mkdirSync(job, { recursive: true });
                function end(msg, pop) { running = null; $("btnSync").textContent = "Caler avec les paroles officielles"; status(pop ? "" : (msg || "")); if (pop) modal(msg, { cancel: false }); }
                var cands = [], full = null, fullDur = 0, clipPcm = null, ff;
                (window.__getFF ? window.__getFF() : Promise.resolve()).then(function () {
                    ff = ffmpegExe();
                    if (!ff) throw new Error("L'outil d'analyse du son (ffmpeg) n'a pas pu être installé. Vérifie ta connexion internet.");
                    status("Recherche des paroles synchronisées de « " + q + " »...");
                    return lrcSearch(q);
                }).then(function (c) {
                    cands = c;
                    if (!cands.length) throw new Error("Pas de paroles synchronisées trouvées pour « " + q + " ».\n\nVérifie le titre (ex : Bloody Paradise ENHYPEN), ou utilise « Détecter les paroles ».");
                    if (fullFile) return fullFile;
                    var d0 = cands[0].duration || 0;
                    return fetchSong((cands[0].trackName || q) + " " + (cands[0].artistName || ""), d0, dir).then(function (f) {
                        if (!f && d0) return fetchSong((cands[0].trackName || q) + " " + (cands[0].artistName || ""), 0, dir);
                        return f;
                    });
                }).then(function (f) {
                    if (!running || running.cancelled) return null;
                    if (!f) throw new Error("Impossible de récupérer le morceau complet.\n\nDonne-le toi-même avec le bouton « … » (MP3 ou vidéo entière).");
                    full = f;
                    status("Analyse du morceau complet...");
                    return decodeMono(full, null, 0, path.join(job, "full.raw"));
                }).then(function (fp) {
                    if (!running || running.cancelled) return null;
                    if (!fp) throw new Error("Impossible de lire le morceau complet : " + path.basename(full));
                    fullDur = fp.length / 8000;
                    return decodeMono(info.path, info.srcIn, info.srcOut - info.srcIn, path.join(job, "clip.raw")).then(function (cpcm) { clipPcm = cpcm; return fp; });
                }).then(function (fp) {
                    if (!fp || !running || running.cancelled) return null;
                    if (!clipPcm) throw new Error("Impossible de lire le son de ton calque.");
                    status("Recherche de ton extrait dans le morceau (vitesse comprise)...");
                    return new Promise(function (res) { setTimeout(function () { res(L.findClip(L.rhythmPrint(clipPcm, 8000), L.rhythmPrint(fp, 8000))); }, 50); });
                }).then(function (m) {
                    if (!running || running.cancelled) return null;
                    if (!m || m.ratio < 1.08 || m.score < 0.6) throw new Error("Ton son ne correspond pas au morceau complet trouvé (" + path.basename(full) + ").\n\nVérifie que c'est bien la même chanson, ou donne toi-même le morceau complet avec le bouton « … ».");
                    var best = cands[0], bd = 1e9;
                    cands.forEach(function (c) { var d = Math.abs((c.duration || 0) - fullDur); if (d < bd) { bd = d; best = c; } });
                    var lines = L.parseLRC(best.syncedLyrics);
                    var map = function (t) { return info.srcIn + (t - m.off) / m.s; };
                    var lw = L.lrcWords(lines, map, info.srcIn, info.srcOut);
                    if (!lw.length) throw new Error("Aucune parole de « " + best.trackName + " » ne tombe dans ton extrait (il est peut-être instrumental).");
                    var userWords = String(hint || "").split(/\s+/).map(L.trim).filter(Boolean);
                    var a0 = Math.max(0, info.srcIn - 1);
                    return decodeStereo(info.path, job, a0, info.srcOut + 0.5 - a0).then(function (pcm) {
                        var ons = pcm ? L.voiceOnsets(pcm, 16000, a0) : [];
                        var use = userWords, ask = Promise.resolve(true);
                        if (userWords.length) {
                            var al0 = L.alignWords(userWords, [lw], ons, info.srcIn, info.srcOut);
                            if (al0.matched < Math.max(2, userWords.length * 0.35)) ask = modal("Tes paroles ne ressemblent pas à celles trouvées pour ce passage (" + al0.matched + "/" + userWords.length + " mots en commun).\n\nTrouvées : « " + lw.map(function (w) { return w.w; }).join(" ").slice(0, 200) + " »\n\nUtiliser les paroles trouvées ? (Non = garder les tiennes)").then(function (yes) { if (yes) use = []; return true; });
                        }
                        return ask.then(function () {
                            var mm = Math.floor(m.off / 60), ss = Math.floor(m.off % 60);
                            var where = " (« " + best.trackName + " », extrait trouvé à " + mm + ":" + (ss < 10 ? "0" : "") + ss + (Math.abs(m.s - 1) > 0.004 ? ", vitesse x" + m.s.toFixed(2) : "") + ")";
                            var words0 = use.length ? use : lw.map(function (w) { return w.w; });
                            // calage précis par le modèle d'alignement
                            return ensureAligner().then(function (ok) {
                                if (!running || running.cancelled) return;
                                if (!ok) throw new Error("noalign");
                                return alignRun(info.path, words0, Math.max(0, info.srcIn - 0.3), info.srcOut + 0.3, job).then(function (times) {
                                    if (!running || running.cancelled) return;
                                    var rr = running; running = null;
                                    $("btnSync").textContent = "Caler avec les paroles officielles";
                                    running = rr;
                                    return placePrecise(info, words0, times, " calés au centième" + where + ".", !use.length);
                                });
                            }).catch(function (e) {
                                alignLog("sync " + (e && (e.stack || e.message) || e));
                                // repli : ancien calage (lignes officielles + attaques de la voix)
                                var words = use.length ? L.alignWords(use, [lw], ons, info.srcIn, info.srcOut).words : L.alignWords(words0, [lw], ons, info.srcIn, info.srcOut).words;
                                var plain = words.map(function (w) { return { t: w.t, w: w.w }; });
                                var rep = info.markers > 0 ? modal("La musique a déjà " + info.markers + " marqueur(s).\nLes remplacer par les mots ?") : Promise.resolve(false);
                                return rep.then(function (replace) {
                                    return host("placeMarkers", info.compId, info.layerIndex, J(plain), !!replace).then(function (r2) {
                                        if (!r2.ok) { end(""); showResult(r2); return; }
                                        if (!use.length) { lyricsBox.value = plain.map(function (w) { return w.w; }).join(" "); try { localStorage.setItem("aura.lyrics", lyricsBox.value); } catch (e2) {} }
                                        end(r2.data + " marqueur(s) posé(s) d'après les paroles officielles" + where + ". Clique sur « Créer les paroles ».");
                                    });
                                });
                            });
                        });
                    });
                }).catch(function (e) {
                    var msg = String((e && e.message) || e || "");
                    if (running && running.cancelled) { end("Annulé."); return; }
                    end(msg || "Erreur.", !!msg);
                });
            });
        }
        function syncClick() { if (running) { stop("Annulé."); $("btnSync").textContent = "Caler avec les paroles officielles"; return; } sync(); }

        return { start: start, sync: syncClick, pickFull: pickFull };
    })();

    $("btnDetect").onclick = function () { Detect.start(); };
    if ($("btnSync")) $("btnSync").onclick = function () { Detect.sync(); };
    if ($("btnSyncFile")) $("btnSyncFile").onclick = function () { Detect.pickFull(); };
    if ($("songTitle")) { try { $("songTitle").value = localStorage.getItem("aura.songTitle") || ""; } catch (e) {} $("songTitle").oninput = function () { try { localStorage.setItem("aura.songTitle", $("songTitle").value); } catch (e) {} }; }
    ["detQual", "detLang"].forEach(function (id) {
        var el = $(id); if (!el) return;
        try { var sv = localStorage.getItem("aura." + id); if (sv) el.value = sv; } catch (e) {}
        el.onchange = function () { try { localStorage.setItem("aura." + id, el.value); } catch (e) {} };
    });

    var REMOTE = "https://raw.githubusercontent.com/auragpro/AuraScript/main/cep/";
    var API = "https://api.github.com/repos/auragpro/AuraScript/contents/cep/";
    var pending = null;

    function versionNewer(a, b) {
        var x = String(a).split("."), y = String(b).split(".");
        for (var i = 0; i < 3; i++) { var d = (parseInt(x[i], 10) || 0) - (parseInt(y[i], 10) || 0); if (d) return d > 0; }
        return false;
    }

    function nodeGet(url, hops, extra) {
        return new Promise(function (resolve, reject) {
            var https; try { https = nodeRequire("https"); } catch (e) { reject(e); return; }
            var hd = { "User-Agent": "AuraScript", "Cache-Control": "no-cache" };
            if (extra) for (var hk in extra) hd[hk] = extra[hk];
            var req = https.get(url, { headers: hd }, function (res) {
                if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && (hops || 0) < 5) {
                    res.resume(); resolve(nodeGet(new URL(res.headers.location, url).toString(), (hops || 0) + 1, extra)); return;
                }
                if (res.statusCode !== 200) { res.resume(); reject(new Error("HTTP " + res.statusCode)); return; }
                var chunks = [];
                res.on("data", function (c) { chunks.push(c); });
                res.on("end", function () { resolve(Buffer.concat(chunks).toString("utf8")); });
            });
            req.on("error", reject);
            req.setTimeout(20000, function () { req.destroy(new Error("délai dépassé")); });
        });
    }
    var headSha = null;
    function getSha() {
        if (!nodeRequire) return Promise.resolve(null);
        return nodeGet("https://api.github.com/repos/auragpro/AuraScript/commits/main?t=" + Date.now(), 0, { Accept: "application/vnd.github.sha" })
            .then(function (t) { t = String(t).trim(); headSha = /^[0-9a-f]{40}$/.test(t) ? t : null; return headSha; }, function () { headSha = null; return null; })
            .then(function (sha) {
                var k = ""; try { k = String(localStorage.getItem("aura.key") || "").toUpperCase().trim(); } catch (e) {}
                if (!sha || !k) return sha;
                return nodeGet("https://raw.githubusercontent.com/auragpro/AuraScript/" + sha + "/cep/version.json").then(function (v) {
                    var j = JSON.parse(v);
                    if (!(j.beta instanceof Array) || j.beta.indexOf(k) < 0) return sha;
                    return nodeGet("https://api.github.com/repos/auragpro/AuraScript/commits/beta?t=" + Date.now(), 0, { Accept: "application/vnd.github.sha" }).then(function (t2) {
                        t2 = String(t2).trim(); if (/^[0-9a-f]{40}$/.test(t2)) headSha = t2; return headSha;
                    }, function () { return sha; });
                }, function () { return sha; });
            });
    }
    function getRemote(f) {
        if (nodeRequire && headSha) {
            return nodeGet("https://raw.githubusercontent.com/auragpro/AuraScript/" + headSha + "/cep/" + f).catch(function () { return getRemoteOld(f); });
        }
        return getRemoteOld(f);
    }
    function getRemoteOld(f) {
        if (nodeRequire) {
            return nodeGet("https://github.com/auragpro/AuraScript/raw/refs/heads/main/cep/" + f + "?t=" + Date.now()).catch(function () { return getRemoteWeb(f); });
        }
        return getRemoteWeb(f);
    }
    function getRemoteWeb(f) {
        var t = "t=" + Date.now();
        return fetch(API + f + "?ref=main&" + t, { cache: "no-store", headers: { Accept: "application/vnd.github.raw" } })
            .then(function (r) { if (!r.ok) throw new Error("api " + r.status); return r.text(); })
            .catch(function () {
                return fetch(REMOTE + f + "?" + t, { cache: "no-store" }).then(function (r) {
                    if (!r.ok) throw new Error(f + " (" + r.status + ")");
                    return r.text();
                });
            });
    }

    function checkUpdate() {
        $("update").textContent = "Vérification...";
        $("btnUpdate").classList.add("hidden");
        getSha().then(function () { return getRemote("version.json"); }).then(function (txt) {
            var info = JSON.parse(txt);
            if (!versionNewer(info.version, VERSION)) { $("update").textContent = "À jour"; return; }
            pending = info;
            $("update").textContent = "v" + info.version + " dispo";
            $("btnUpdate").classList.remove("hidden");
        }).catch(function (e) {
            $("update").textContent = "";
            status("Impossible de vérifier les mises à jour : " + (e && e.message ? e.message : e));
        });
    }

    function applyUpdate() {
        if (!pending) return;
        if (!fs) { modal("La mise à jour automatique a besoin de Node.js, qui n'est pas disponible dans ce panneau.", { cancel: false }); return; }
        var info = pending, base = extensionPath(), btn = $("btnUpdate");
        btn.disabled = true; btn.textContent = "Mise à jour...";
        Promise.all(info.files.map(function (f) {
            return getRemote(f).then(function (t) { return { f: f, t: t }; });
        })).then(function (all) {
            all.forEach(function (x) {
                var dest = path.join(base, x.f);
                fs.mkdirSync(path.dirname(dest), { recursive: true });
                fs.writeFileSync(dest + ".new", x.t, "utf8");
            });
            all.forEach(function (x) { var dest = path.join(base, x.f); fs.renameSync(dest + ".new", dest); });
            var nl = [];
            (info.history || []).forEach(function (h) { if (h && h.v && versionNewer(h.v, VERSION)) (h.notes || []).forEach(function (n) { nl.push("v" + h.v + " · " + n); }); });
            if (!nl.length) nl = info.notes || [];
            try { localStorage.setItem("aura.notes", JSON.stringify(nl)); } catch (e) {}
            return loadHost().then(function () { location.reload(); });
        }).catch(function (e) {
            btn.disabled = false; btn.textContent = "Mettre à jour";
            modal("La mise à jour a échoué :\n" + (e && e.message ? e.message : e) + "\n\nVérifie ta connexion internet puis réessaie.", { cancel: false });
        });
    }
    $("btnUpdate").onclick = applyUpdate;
    $("update").onclick = checkUpdate;
    $("update").title = "Cliquer pour vérifier les mises à jour";

    function showNotes() {
        var notes = null;
        try { notes = JSON.parse(localStorage.getItem("aura.notes") || "null"); localStorage.removeItem("aura.notes"); } catch (e) {}
        if (!notes || !notes.length) return;
        var ul = $("bannerList");
        notes.forEach(function (n) { var li = document.createElement("li"); li.textContent = n; ul.appendChild(li); });
        $("banner").classList.remove("hidden");
        $("bannerOk").onclick = function () { $("banner").classList.add("hidden"); };
    }

    var Lock = (function () {
        var LIC_URL = "https://script.google.com/macros/s/AKfycbwMWALMntIEasC5AYYsxz_K8YLWGGSRvQ4DJujTIch1H9q0dFEgQKZODJGfopWxIDY-kA/exec";
        function norm(k) { return String(k || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^(AURA)?(.{4})(.{4})(.{4})$/, "AURA-$2-$3-$4"); }
        function pcId() {
            var src = "?";
            try { var o = nodeRequire("os"); src = String(o.hostname()).toLowerCase() + "|" + String(o.userInfo().username).toLowerCase() + "|" + process.platform; } catch (e) {}
            try { return nodeRequire("crypto").createHash("sha256").update("aurapc:" + src, "utf8").digest("hex").slice(0, 16); } catch (e2) { return src; }
        }
        var PC = pcId();
        function ask(k) {
            var url = LIC_URL + "?key=" + encodeURIComponent(k) + "&pc=" + encodeURIComponent(PC) + "&t=" + Date.now();
            var p = nodeRequire ? nodeGet(url) : fetch(url, { cache: "no-store" }).then(function (r) { return r.text(); });
            return p.then(function (t) { try { return JSON.parse(t); } catch (e) { return { net: true }; } }, function () { return { net: true }; });
        }
        function unlock() { document.body.classList.remove("locked"); $("lock").classList.add("hidden"); }
        function lock(msg) {
            document.body.classList.add("locked"); $("lock").classList.remove("hidden");
            $("lockMsg").textContent = msg || "";
            setTimeout(function () { try { $("lockKey").focus(); } catch (e) {} }, 50);
        }
        function forget() { try { localStorage.removeItem("aura.key"); localStorage.removeItem("aura.keyok"); } catch (e) {} }
        function submit() {
            var k = norm($("lockKey").value);
            if (!/^AURA-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(k)) { $("lockMsg").textContent = "Format attendu : AURA-XXXX-XXXX-XXXX"; return; }
            $("lockBtn").disabled = true; $("lockMsg").textContent = "Vérification...";
            ask(k).then(function (r) {
                $("lockBtn").disabled = false;
                if (r.net) { $("lockMsg").textContent = "Impossible de vérifier la clé : vérifie ta connexion internet."; return; }
                if (!r.ok) { $("lockMsg").textContent = /utilis/i.test(r.msg || "") ? "Cette clé a déjà été utilisée." : "Clé invalide."; return; }
                try { localStorage.setItem("aura.key", k); localStorage.setItem("aura.keyok", "1"); } catch (e) {}
                unlock(); status("Clé activée. Bienvenue !");
            });
        }
        function init() {
            $("lockBtn").onclick = submit;
            $("lockKey").addEventListener("keydown", function (e) { if (e.key === "Enter") submit(); });
            var k = "", okd = false;
            try { k = localStorage.getItem("aura.key") || ""; okd = localStorage.getItem("aura.keyok") === "1"; } catch (e) {}
            if (!k || !okd) { forget(); lock(""); return; }
            unlock();
            function check() {
                ask(k).then(function (r) {
                    if (!r.net && !r.ok) { forget(); lock("Ta clé n'est plus valide."); return; }
                    if (r.ok) { try { localStorage.setItem("aura.lastok", String(Date.now())); } catch (e) {} return; }
                    var last = 0; try { last = +localStorage.getItem("aura.lastok") || 0; } catch (e2) {}
                    if (last && Date.now() - last > 3 * 864e5) lock("Connecte-toi à internet pour vérifier ta clé.");
                });
            }
            setTimeout(check, 4000);
            setInterval(check, 10 * 60 * 1000);
        }
        return { init: init };
    })();
    Lock.init();

    var Valo = (function () {
        var CATS = [];
        var openCut = null, data = { clips: [], cuts: [] }, filter = "TOUT", catDel = false, clipDel = false, picked = {}, query = "", closed = {};
        var dlgClip = null, dlgNew = null, dlgTags = {}, dlgPts = [], clickT = 0, curId = "", fps = 60;
        var ROOT = path.join(process.env.APPDATA || os.homedir(), "AuraScript");
        function file() { return path.join(ROOT, "valo-clips.json"); }
        function load() {
            try { data = JSON.parse(fs.readFileSync(file(), "utf8")); } catch (e) { data = {}; }
            if (!Array.isArray(data.clips)) data.clips = [];
            if (!Array.isArray(data.cuts)) data.cuts = [];
            if (!Array.isArray(data.cats)) data.cats = ["Flickaway", "Jett Dash", "Kunai Jett", "2K", "3K", "4K"];
            if (!data.cats.some(isGS)) data.cats.push("Green screen");
            CATS = data.cats; sortAll();
        }
        function cmpN(a, b) { return String(a).localeCompare(String(b), "fr", { numeric: true, sensitivity: "base" }); }
        var dragCat = null, dragClip = null, msel = {};
        function moving(c) { var ids = Object.keys(msel); if (msel[c.id] && ids.length > 1) return data.clips.filter(function (x) { return msel[x.id]; }); return [c]; }
        function dropTarget(el, can, act) {
            el.addEventListener("dragover", function (e) { if (!dragClip || !can()) return; e.preventDefault(); e.stopPropagation(); el.classList.add("vl-dropon"); });
            el.addEventListener("dragleave", function (e) { if (!e.relatedTarget || !el.contains(e.relatedTarget)) el.classList.remove("vl-dropon"); });
            el.addEventListener("drop", function (e) { if (!dragClip) return; e.preventDefault(); e.stopPropagation(); el.classList.remove("vl-dropon"); document.body.classList.remove("vl-dragging"); var c = dragClip; dragClip = null; if (!can()) return; var all = moving(c); all.forEach(act); if (all.length > 1) status(all.length + " clips déplacés."); msel = {}; save(); render(); });
        }
        function sortAll() { if (!data.catManual) CATS.sort(cmpN); data.cuts.sort(function (a, b) { return cmpN(a.name, b.name); }); }
        function save() { try { fs.mkdirSync(ROOT, { recursive: true }); fs.writeFileSync(file(), JSON.stringify(data, null, 1), "utf8"); } catch (e) { status("Impossible d'enregistrer les clips : " + e.message); } }
        function furl(p) { return "file:///" + encodeURI(String(p).replace(/\\/g, "/")).replace(/#/g, "%23").replace(/\?/g, "%3F"); }
        function uid(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }
        function cutName(id) { for (var i = 0; i < data.cuts.length; i++) if (data.cuts[i].id === id) return data.cuts[i].name; return ""; }
        function kidsOf(id) { return data.cuts.filter(function (k) { return (k.parent || null) === (id || null) || (id === null && k.parent && !cutName(k.parent)); }); }
        function descIds(id) { var out = [id], i = 0; while (i < out.length) { var cur = out[i++]; data.cuts.forEach(function (k) { if (k.parent === cur && out.indexOf(k.id) < 0) out.push(k.id); }); } return out; }
        function cutPath(id) { var parts = [], g = 0, k = cutObj(id); while (k && g++ < 20) { parts.unshift(k.name); k = k.parent ? cutObj(k.parent) : null; } return parts.join(" / "); }
        function renameCut(k) {
            modal("Renommer « " + k.name + " » :", { input: k.name }).then(function (v) {
                v = String((v && v.text !== undefined ? v.text : v) || "").replace(/^\s+|\s+$/g, "");
                if (!v || v === true) return;
                k.name = v; sortAll(); save(); render();
            });
        }
        function renameCat(c) {
            var cc = data.catCurve || (data.catCurve = {}), sel = cc[c] || "";
            var ov = document.createElement("div"); ov.className = "modal";
            var box = document.createElement("div"); box.className = "modal-box vl-ccbox"; ov.appendChild(box);
            var tt = document.createElement("div"); tt.className = "modal-text"; tt.textContent = "Catégorie « " + c + " »"; box.appendChild(tt);
            var inp = document.createElement("input"); inp.type = "text"; inp.value = c; inp.spellcheck = false; box.appendChild(inp);
            var lb = document.createElement("div"); lb.className = "vl-cclbl"; lb.textContent = "Courbe pour cette catégorie"; box.appendChild(lb);
            var grid = document.createElement("div"); grid.className = "thumbs vl-ccgrid"; box.appendChild(grid);
            var tiles = [];
            function tile(k) {
                var d = document.createElement("div"); d.className = "thumb" + ((k ? k.id : "") === sel ? " sel" : "");
                if (k) { var cv = document.createElement("canvas"); d.appendChild(cv); d.title = k.name; }
                else { d.className += " vl-ccnone"; d.textContent = "Celle d'en haut"; d.title = "Utiliser la courbe choisie en haut de l'onglet Clips"; }
                d.onclick = function () { sel = k ? k.id : ""; tiles.forEach(function (x) { x.d.classList.toggle("sel", (x.k ? x.k.id : "") === sel); if (x.k) thumb(x.d.querySelector("canvas"), x.k, (x.k.id === sel)); }); };
                d.ondblclick = function () { d.onclick(); done(true); };
                grid.appendChild(d); tiles.push({ d: d, k: k });
            }
            tile(null); lib.forEach(tile);
            var row = document.createElement("div"); row.className = "row end";
            var bc = document.createElement("button"); bc.className = "btn"; bc.textContent = "Annuler";
            var bo = document.createElement("button"); bo.className = "btn primary"; bo.textContent = "OK";
            row.appendChild(bc); row.appendChild(bo); box.appendChild(row);
            document.body.appendChild(ov);
            requestAnimationFrame(function () { tiles.forEach(function (x) { if (x.k) thumb(x.d.querySelector("canvas"), x.k, x.k.id === sel); }); inp.focus(); inp.select(); });
            function done(okk) {
                if (ov.parentNode) ov.parentNode.removeChild(ov);
                document.removeEventListener("keydown", kd, true);
                if (!okk) return;
                if ((cc[c] || "") !== sel) {
                    if (sel) cc[c] = sel; else delete cc[c];
                    var kn = (lib.filter(function (k) { return k.id === sel; })[0] || {}).name || "";
                    status(sel ? "Les clips de « " + c + " » utiliseront la courbe « " + kn + " »." : "« " + c + " » utilise la courbe choisie en haut.");
                }
                var v = String(inp.value || "").replace(/^\s+|\s+$/g, "");
                if (v && v !== c && v.toUpperCase() !== "TOUT") {
                    if (CATS.indexOf(v) >= 0) status("La catégorie « " + v + " » existe déjà.");
                    else {
                        CATS[CATS.indexOf(c)] = v;
                        if (cc[c]) { cc[v] = cc[c]; delete cc[c]; }
                        data.cuts.forEach(function (k) { if (k.cat === c) k.cat = v; });
                        data.clips.forEach(function (x) { x.tags = x.tags.map(function (t) { return t === c ? v : t; }); });
                        if (filter === c) filter = v;
                        sortAll();
                    }
                }
                save(); render();
            }
            function kd(e) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(false); } else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); done(true); } }
            document.addEventListener("keydown", kd, true);
            bc.onclick = function () { done(false); }; bo.onclick = function () { done(true); };
            ov.addEventListener("mousedown", function (e) { if (e.target === ov) done(false); });
        }

        function curCurve() { for (var i = 0; i < lib.length; i++) if (lib[i].id === curId) return lib[i]; return null; }
        function curveFor(c) {
            var cc = data.catCurve || {}, t = c.tags || [], k = cutObj(c.cut), cands = t.slice();
            if (k && k.cat) cands.unshift(k.cat);
            for (var i = 0; i < cands.length; i++) { var id = cc[cands[i]]; if (id) for (var j = 0; j < lib.length; j++) if (lib[j].id === id) return lib[j]; }
            return curCurve();
        }
        function thumb(cv, c, sel) {
            var f = fitCanvas(cv); f.g.clearRect(0, 0, f.w, f.h);
            if (!c) return;
            var dark = sel && !document.body.classList.contains("studio");
            drawCurve(f.g, c, mapper(f.w, f.h, 5), dark ? "#111" : "#e8e8e8", 1.4, true, dark ? "#777" : "#555");
        }
        function showCurrent() {
            var c = curCurve();
            $("vlCurveName").textContent = c ? c.name + (c.keys === 3 ? " · 3 clés" : " · 2 clés") : "Aucune courbe enregistrée";
            requestAnimationFrame(function () { thumb($("vlCurveCv"), c, false); if (!$("vlDlg").classList.contains("hidden")) drawGraph(); });
        }
        function fillCurves() {
            if (!curCurve()) curId = lib.length ? lib[0].id : "";
            var pop = $("vlCurvePop"); pop.innerHTML = "";
            function add(c) {
                var d = document.createElement("div"); d.className = "thumb" + (c.id === curId ? " sel" : "");
                var cv = document.createElement("canvas"); var nm = document.createElement("div"); nm.className = "name"; nm.textContent = c.name;
                d.appendChild(cv); d.appendChild(nm); d.title = c.name;
                d.onclick = function () { pick(c.id); };
                d._c = c; pop.appendChild(d);
            }
            function head(t) { var h = document.createElement("div"); h.className = "thumb-group"; h.textContent = t; pop.appendChild(h); }
            [[2, "2 clés"], [3, "3 clés"]].forEach(function (g) {
                var items = lib.filter(function (c) { return (c.keys === 3 ? 3 : 2) === g[0]; });
                if (!items.length) return;
                head(g[1]); items.forEach(add);
            });
            showCurrent();
        }
        function openPop(on) {
            $("vlCurvePop").classList.toggle("hidden", !on);
            if (on) requestAnimationFrame(function () { [].forEach.call($("vlCurvePop").querySelectorAll(".thumb"), function (d) { thumb(d.querySelector("canvas"), d._c, d.classList.contains("sel")); }); });
        }
        function pick(id) {
            curId = id; try { localStorage.setItem("aura.vlCurve", id); } catch (e) {}
            openPop(false); fillCurves();
            var c = curCurve(); if (c) status("Courbe « " + c.name + " » pour les prochains clips posés.");
        }

        function renderFilters() {
            var f = $("vlFilters"); f.innerHTML = "";
            if (filter !== "TOUT" && CATS.indexOf(filter) < 0) filter = "TOUT";
            ["TOUT"].concat(CATS).forEach(function (c) {
                var n = c === "TOUT" ? data.clips.length : data.clips.filter(function (x) { return x.tags.indexOf(c) >= 0; }).length;
                var del = catDel && c !== "TOUT";
                var b = document.createElement("button"); b.className = "ed-chip" + (filter === c && !catDel ? " on" : "") + (del ? " vl-del" : ""); b.textContent = c + " " + n + (del ? "  ×" : "");
                b.onclick = function () {
                    if (!del) { if (!catDel) { filter = c; openCut = null; render(); } return; }
                    modal("Supprimer la catégorie « " + c + " » ? (les clips restent, ils perdent juste cette catégorie)").then(function (yes) {
                        if (!yes) return;
                        CATS.splice(CATS.indexOf(c), 1);
                        data.cuts.forEach(function (k) { if (k.cat === c) k.cat = null; });
                        data.clips.forEach(function (x) { x.tags = x.tags.filter(function (t) { return t !== c; }); });
                        save(); render();
                    });
                };
                if (c !== "TOUT" && !catDel) {
                    var ccv = (data.catCurve || {})[c], ccn = ccv ? ((lib.filter(function (k) { return k.id === ccv; })[0] || {}).name || "") : "";
                    if (ccn) b.textContent += " 〜";
                    b.title = (ccn ? "Courbe : " + ccn + "\n" : "") + "Clic droit ou double clic : renommer / choisir sa courbe\nGlisse un clip ici pour l'ajouter à cette catégorie";
                    dropTarget(b, function () { return true; }, function (x) { if (x.tags.indexOf(c) < 0) x.tags.push(c); status("« " + x.name + " » ajouté à « " + c + " »."); });
                    b.addEventListener("contextmenu", function (e) { e.preventDefault(); renameCat(c); });
                    b.addEventListener("dblclick", function (e) { e.preventDefault(); renameCat(c); });
                    b.draggable = true;
                    b.addEventListener("dragstart", function (e) { dragCat = c; e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", c); } catch (x) {} b.classList.add("vl-drag"); });
                    b.addEventListener("dragend", function () { dragCat = null; b.classList.remove("vl-drag"); });
                    b.addEventListener("dragover", function (e) { if (dragCat === null) return; e.preventDefault(); e.stopPropagation(); });
                    b.addEventListener("drop", function (e) {
                        if (dragCat === null) return;
                        e.preventDefault(); e.stopPropagation();
                        var from = CATS.indexOf(dragCat), to = CATS.indexOf(c); dragCat = null;
                        if (from < 0 || to < 0 || from === to) return;
                        var r0 = b.getBoundingClientRect(), after = e.clientX > r0.left + r0.width / 2;
                        var item = CATS.splice(from, 1)[0]; to = CATS.indexOf(c) + (after ? 1 : 0);
                        CATS.splice(to, 0, item); data.catManual = true; save(); render();
                    });
                }
                f.appendChild(b);
            });
            var add = document.createElement("button"); add.className = "ed-chip vl-cat-btn"; add.textContent = "+"; add.title = "Ajouter une catégorie";
            add.onclick = function () {
                modal("Nom de la nouvelle catégorie :", { input: "" }).then(function (v) {
                    v = String(v || "").replace(/^\s+|\s+$/g, "");
                    if (!v || v.toUpperCase() === "TOUT") return;
                    if (CATS.indexOf(v) < 0) { CATS.push(v); sortAll(); }
                    catDel = false; save(); render();
                });
            };
            var tr = document.createElement("button"); tr.className = "ed-chip vl-cat-btn" + (catDel ? " on" : ""); tr.title = catDel ? "Terminer" : "Supprimer des catégories";
            tr.innerHTML = catDel ? "OK" : TRASH;
            tr.onclick = function () { catDel = !catDel; render(); };
            f.appendChild(add); f.appendChild(tr);
        }
        var TRASH = '<svg viewBox="0 0 16 16" width="10" height="10"><path fill="currentColor" d="M6 1.5h4l.5 1H14v1.5H2V2.5h3.5zM3.2 5h9.6l-.7 9.1c-.05.8-.7 1.4-1.5 1.4H5.4c-.8 0-1.45-.6-1.5-1.4z"/></svg>';

        function endOff() { if (!$("vlEndAuto").checked) return null; var n = parseInt($("vlEndOff").value, 10); return isNaN(n) || n < 0 ? 0 : n; }
        function needPts() { return 2; }
        function clipPts(c) { return (c.points || []).slice(); }
        function revOn() { var e = $("vlRev"); return !e || e.checked; }
        function rmOn() { var e = $("vlRmOn"); return !e || e.checked; }
        function rmUi() { var on = rmOn(); $("vlRmLbl").textContent = on ? "Time remap activé" : "Time remap désactivé (1re keyframe, sans frame blending)"; var rr = document.querySelectorAll(".vl-revrow")[1]; if (rr) rr.classList.toggle("vl-off", !on); var er = document.querySelector(".vl-endrow"); if (er) er.classList.toggle("vl-off", !on || !revOn()); }
        function placePts(c) { var p = clipPts(c); return (!revOn() && p.length > 2) ? p.slice(0, 2) : p; }
        function revUi() { var on = revOn(); $("vlRevLbl").textContent = on ? "Reverse : 3 keyframes" : "Sans reverse : 2 keyframes"; var er = document.querySelector(".vl-endrow"); if (er) er.classList.toggle("vl-off", !on || !rmOn()); }
        function clipTile(c) {
            var ready = c.remap && clipPts(c).length >= needPts();
            var b = document.createElement("button");
            b.className = "btn ed-item vl-item" + (ready ? " ready" : "") + (clipDel && picked[c.id] ? " picked" : "") + (isUsed(c) ? " used" : "");
            b.title = c.name + "\n" + (c.tags.join(", ") || "sans catégorie") + "\n" + (ready ? "Prêt : clic = poser entre les marqueurs" : "Clic : placer les points du time remap") + "\nDouble clic : modifier";
            var nm = document.createElement("span"); nm.className = "nm"; nm.textContent = c.name;
            var sub = document.createElement("span"); sub.className = "sub"; sub.textContent = (ready ? "● prêt · " + clipPts(c).length + " pt" + (clipPts(c).length > 1 ? "s" : "") : (c.remap ? "○ points à placer" : "sans time remap")) + (c.tags.length ? " · " + c.tags.join(" · ") : "");
            var th = document.createElement("div"); th.className = "vl-th";
            var dot = document.createElement("span"); dot.className = "vl-dot" + (ready ? " ok" : ""); th.appendChild(dot);
            b.appendChild(th); b.appendChild(nm); b.appendChild(sub);
            lazy(th, function () { thumbFor(c, function (src) { var im = new Image(); im.decoding = "async"; im.onload = function () { th.insertBefore(im, dot); }; im.src = src; }); });
            if (msel[c.id]) b.classList.add("vl-msel");
            b.addEventListener("click", function (e) {
                if (!clipDel && (e.ctrlKey || e.shiftKey || e.metaKey)) { clearTimeout(clickT); if (msel[c.id]) delete msel[c.id]; else msel[c.id] = true; b.classList.toggle("vl-msel", !!msel[c.id]); var n = Object.keys(msel).length; status(n ? n + " clip(s) sélectionné(s) — glisse-les dans un couteau ou une catégorie (Échap pour annuler)." : ""); return; }
                if (clipDel) { if (picked[c.id]) delete picked[c.id]; else picked[c.id] = true; b.classList.toggle("picked", !!picked[c.id]); updDel(); return; }
                clearTimeout(clickT);
                clickT = setTimeout(function () { if (ready || !c.remap || !rmOn()) insert(c); else openDlg(c); }, 260);
            });
            b.addEventListener("dblclick", function () { if (clipDel) return; clearTimeout(clickT); openDlg(c); });
            if (!clipDel) {
                b.draggable = true;
                b.addEventListener("dragstart", function (e) { dragClip = c; if (!msel[c.id]) msel = {}; setTimeout(function () { document.body.classList.add("vl-dragging"); }, 0); e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", c.id); } catch (x) {} b.classList.add("vl-drag"); });
                b.addEventListener("dragend", function () { dragClip = null; document.body.classList.remove("vl-dragging"); b.classList.remove("vl-drag"); [].forEach.call(document.querySelectorAll(".vl-dropon"), function (x) { x.classList.remove("vl-dropon"); }); });
            }
            return b;
        }
        function cutCard(k, clips) {
            var b = document.createElement("button"); b.className = "btn ed-item vl-item vl-cutcard" + (clipDel ? " deletable" : "");
            var th = document.createElement("div"); th.className = "vl-th";
            var cnt = document.createElement("span"); cnt.className = "vl-count"; cnt.textContent = clips.length; th.appendChild(cnt);
            var nm = document.createElement("span"); nm.className = "nm"; nm.textContent = k.name;
            var sub = document.createElement("span"); sub.className = "sub"; sub.textContent = clipDel ? "Clic : supprimer ce couteau" : clips.length + " clip" + (clips.length > 1 ? "s" : "");
            b.appendChild(th); b.appendChild(nm); b.appendChild(sub);
            var ids0 = descIds(k.id), first = clips[0] || data.clips.filter(function (x) { return ids0.indexOf(x.cut) >= 0; })[0];
            var nk = kidsOf(k.id).length;
            if (!clipDel && nk) sub.textContent = nk + " dossier" + (nk > 1 ? "s" : "") + " · " + sub.textContent;
            b.addEventListener("contextmenu", function (e) { e.preventDefault(); if (!clipDel) renameCut(k); });
            dropTarget(b, function () { return !clipDel; }, function (c) { c.cut = k.id; if (k.cat && c.tags.indexOf(k.cat) < 0) c.tags.push(k.cat); status("« " + c.name + " » rangé dans « " + cutPath(k.id) + " »."); });
            if (first) lazy(th, function () { thumbFor(first, function (src) { var im = new Image(); im.decoding = "async"; im.onload = function () { th.insertBefore(im, cnt); }; im.src = src; }); });
            b.title = clipDel ? "Supprimer « " + k.name + " »" : "Ouvrir « " + k.name + " »\nClic droit : renommer";
            b.onclick = function () {
                if (!clipDel) { openCut = k.id; render(); $("vlList").scrollIntoView && $("vlCard").scrollIntoView({ block: "start" }); return; }
                modal("Supprimer « " + k.name + " » ? (ses clips et sous-dossiers remontent d'un niveau)").then(function (yes) {
                    if (!yes) return;
                    data.cuts = data.cuts.filter(function (x) { return x !== k; });
                    data.cuts.forEach(function (x) { if (x.parent === k.id) x.parent = k.parent || null; });
                    data.clips.forEach(function (c) { if (c.cut === k.id) c.cut = k.parent || null; });
                    save(); render();
                });
            };
            return b;
        }
        function grid() { var g = document.createElement("div"); g.className = "ed-grid vl-cut-grid"; return g; }
        function render() {
            renderFilters();
            if (lzObs) { lzObs.disconnect(); lzObs = null; }
            var box = $("vlList"); box.innerHTML = "";
            var q = query.toLowerCase();
            var list = data.clips.filter(function (x) { return filter === "TOUT" || x.tags.indexOf(filter) >= 0; }).sort(function (a, b) { return cmpN(a.name, b.name); });
            if (openCut && !cutName(openCut)) openCut = null;
            try { localStorage.setItem("aura.vlView", JSON.stringify({ f: filter, k: openCut })); } catch (e0) {}
            if (openCut) {
                list = data.clips.slice().sort(function (a, b) { return cmpN(a.name, b.name); });
                var inside = list.filter(function (x) { return x.cut === openCut; });
                var ok0 = cutObj(openCut), par = ok0.parent && cutName(ok0.parent) ? ok0.parent : null;
                var head = document.createElement("div"); head.className = "vl-open-head";
                var back = document.createElement("button"); back.className = "btn small"; back.textContent = "← " + (par ? cutName(par) : "Couteaux"); back.onclick = function () { openCut = par; render(); };
                dropTarget(back, function () { return true; }, function (c) { c.cut = par; status("« " + c.name + " » sorti de « " + ok0.name + " »."); });
                var t = document.createElement("span"); t.className = "t"; t.textContent = cutPath(openCut); t.title = "Clic : renommer"; t.style.cursor = "pointer"; t.onclick = function () { renameCut(ok0); };
                var n = document.createElement("span"); n.className = "count"; n.textContent = inside.length + " clip" + (inside.length > 1 ? "s" : "");
                head.appendChild(back); head.appendChild(t); head.appendChild(n); box.appendChild(head);
                var subs = kidsOf(openCut);
                if (subs.length) { var gs = grid(); subs.forEach(function (k) { var ids = descIds(k.id); gs.appendChild(cutCard(k, list.filter(function (x) { return ids.indexOf(x.cut) >= 0; }))); }); box.appendChild(gs); if (inside.length) { var hs = document.createElement("div"); hs.className = "thumb-group"; hs.textContent = "Clips"; box.appendChild(hs); } }
                if (!inside.length && subs.length) return;
                if (!inside.length) { box.insertAdjacentHTML("beforeend", '<div class="fx-empty">Aucun clip dans ce couteau' + (filter !== "TOUT" ? " pour « " + filter + " »" : "") + '. Glisse des vidéos ici ou double clic sur un clip → Couteau.</div>'); return; }
                var gi = grid(); inside.forEach(function (c) { gi.appendChild(clipTile(c)); }); box.appendChild(gi);
                return;
            }
            if (!data.clips.length && !data.cuts.length) { box.innerHTML = '<div class="fx-empty">Aucun clip. Clique sur « + » ou glisse tes vidéos ici.</div>'; return; }
            var hit = function (x) { return x.name.toLowerCase().indexOf(q) >= 0; };
            var cuts = (q ? data.cuts : kidsOf(null)).filter(function (k) { var ids = descIds(k.id); return (!q || k.name.toLowerCase().indexOf(q) >= 0) && (filter === "TOUT" || k.cat === filter || list.some(function (x) { return ids.indexOf(x.cut) >= 0; })); });
            var loose = list.filter(function (x) { return !x.cut || !cutName(x.cut); });
            if (q) {
                loose = loose.filter(hit);
                var inCuts = list.filter(function (x) { return x.cut && cutName(x.cut) && hit(x) && !cuts.some(function (k) { return k.id === x.cut; }); });
                if (inCuts.length) {
                    var hc = document.createElement("div"); hc.className = "thumb-group"; hc.textContent = "Clips"; 
                    var gq = grid(); inCuts.forEach(function (c) { gq.appendChild(clipTile(c)); });
                    loose = loose.length ? loose : [];
                    box.appendChild(hc); box.appendChild(gq);
                }
            }
            if (cuts.length) {
                var gc = grid();
                cuts.forEach(function (k) { var ids = descIds(k.id); gc.appendChild(cutCard(k, list.filter(function (x) { return ids.indexOf(x.cut) >= 0; }))); });
                box.appendChild(gc);
            }
            if (loose.length) {
                if (cuts.length) { var h2 = document.createElement("div"); h2.className = "thumb-group"; h2.textContent = "Sans couteau"; box.appendChild(h2); }
                var gl = grid(); loose.forEach(function (c) { gl.appendChild(clipTile(c)); }); box.appendChild(gl);
            }
            if (!box.children.length) box.innerHTML = '<div class="fx-empty">' + (q ? 'Rien ne correspond à « ' + query.replace(/</g, "") + ' ».' : 'Aucun clip dans « ' + filter.replace(/</g, "") + ' ».') + '</div>';
        }

        var thQ = [], thBusy = false, thMem = {};
        var lzObs = null;
        function lazy(el, fn) {
            if (!window.IntersectionObserver) { fn(); return; }
            if (!lzObs) lzObs = new IntersectionObserver(function (es) {
                es.forEach(function (e) { if (e.isIntersecting) { lzObs.unobserve(e.target); var f2 = e.target._lz; e.target._lz = null; if (f2) f2(); } });
            }, { root: $("scroller"), rootMargin: "200px" });
            el._lz = fn; lzObs.observe(el);
        }
        function thumbFor(c, cb) {
            var tk0 = c.path + "|" + (c.inT || 0);
            if (thMem[tk0]) { cb(thMem[tk0]); return; }
            for (var qi = 0; qi < thQ.length; qi++) if (thQ[qi].c.path + "|" + (thQ[qi].c.inT || 0) === tk0) { var old = thQ[qi].cb; thQ[qi].cb = function (u) { old(u); cb(u); }; return; }
            thQ.push({ c: c, cb: cb }); thNext();
        }
        function thNext() {
            if (thBusy || !thQ.length) return;
            var j = thQ.shift(), c = j.c;
            var tk = c.path + "|" + (c.inT || 0);
            if (thMem[tk]) { j.cb(thMem[tk]); thNext(); return; }
            var ff = (fs && cp) ? ffmpeg() : null, st;
            try { st = fs.statSync(c.path); } catch (e) { st = null; }
            if (!st) { thNext(); return; }
            if (!ff) { if (fs && cp) { thQ.unshift(j); thBusy = true; getFF().then(function () { thBusy = false; if (ffmpeg()) thNext(); }); } return; }
            var key = nodeRequire("crypto").createHash("sha1").update(c.path + "|" + st.size + "|" + st.mtimeMs + (c.inT ? "|" + c.inT : "")).digest("hex").slice(0, 16);
            var dir = path.join(ROOT, "thumbs"), out = path.join(dir, key + ".jpg");
            function done(okk) { thBusy = false; if (okk) { thMem[tk] = furl(out) + "?" + key; j.cb(thMem[tk]); } setTimeout(thNext, 30); }
            if (fs.existsSync(out)) { done(true); return; }
            thBusy = true;
            try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
            function grab(ss) { return run(ff, ["-hide_banner", "-y", "-threads", "1", "-ss", ss, "-i", c.path, "-frames:v", "1", "-vf", "scale=320:-2", "-q:v", "5", out]); }
            var t0 = c.inT || 0;
            grab(String(t0 ? t0 + 0.05 : 1)).then(function (r) { return (r.code === 0 && fs.existsSync(out)) ? r : grab(String(t0)); }).then(function (r) { done(r.code === 0 && fs.existsSync(out)); });
        }

        function updDel() {
            var n = Object.keys(picked).length;
            $("vlDelInfo").textContent = n ? n + " clip(s) sélectionné(s)" : "Clique sur les clips à supprimer";
            $("vlDelOk").disabled = !n; $("vlDelOk").textContent = n ? "Supprimer (" + n + ")" : "Supprimer";
        }
        function setClipDel(on) {
            clipDel = on; picked = {};
            $("vlTrash").classList.toggle("on", on); $("vlDelBar").classList.toggle("hidden", !on);
            updDel(); render();
        }

        var used = [], usedT = 0;
        function norm(p) { return String(p || "").replace(/\//g, "\\").toLowerCase(); }
        function isUsed(c) {
            for (var q = 0; q < used.length; q++) if (used[q].id) { if (used[q].id === c.id) return true; }
            var p = norm(c.path);
            var part = c.inT && c.outT;
            var same = 0; for (var z = 0; z < data.clips.length; z++) if (norm(data.clips[z].path) === p) same++;
            for (var i = 0; i < used.length; i++) if (!used[i].id && norm(used[i].p) === p && (part ? Math.abs(used[i].o - c.inT) < 0.05 : same < 2)) return true;
            return false;
        }
        function refreshUsed() {
            clearTimeout(usedT);
            usedT = setTimeout(function () {
                if (window.__hostBusy()) { refreshUsed(); return; }
                host("valoUsed").then(function (r) {
                    var nu = (r && r.ok && r.data) || [];
                    if (JSON.stringify(nu) === JSON.stringify(used)) return;
                    used = nu; render();
                });
            }, 150);
        }
        function isGS(t) { return /green\s*-?\s*screen/i.test(String(t || "")); }
        var inserting = false;
        function insert(c) {
            if (inserting) return;
            inserting = true;
            status("Pose de « " + c.name + " »...");
            var pxs = [], seen = {};
            host("valoInsert", J({ path: c.path, name: c.name, proxies: pxs, atCursor: (c.tags || []).some(isGS), ignore: data.clips.filter(function (x) { return (x.tags || []).some(isGS); }).map(function (x) { return x.path; }), remap: !!(c.remap && rmOn()), inT: (c.remap && rmOn()) ? 0 : (c.remap ? (clipPts(c)[0] || 0) : (c.inT || 0)), outT: c.remap ? null : (c.outT || null), points: placePts(c), endOff: endOff(), curve: (c.remap && rmOn()) ? curveFor(c) : null, cid: c.id })).then(function (r) { inserting = false; showResult(r); refreshUsed(); }, function () { inserting = false; });
        }

        var ffP = null;
        window.__getFF = function () { return getFF(); };
        function getFF() {
            if (ffmpeg()) return Promise.resolve(true);
            if (ffP) return ffP;
            var dir = path.join(ROOT, "whisper"), zip = path.join(dir, "ffmpeg.zip"), dst = path.join(dir, "ffmpeg");
            var urls = ["https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-n9.0-latest-win64-lgpl-shared-9.0.zip", "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-lgpl-shared.zip"];
            try { fs.mkdirSync(dst, { recursive: true }); } catch (e) {}
            status("Installation de l'outil vidéo (une seule fois)...");
            function tryU(i) {
                if (i >= urls.length) return Promise.resolve(false);
                return run("curl.exe", ["-s", "-L", "--fail", "-o", zip, urls[i]]).then(function (r) {
                    if (r.code !== 0 || !fs.existsSync(zip)) return tryU(i + 1);
                    return run("tar", ["-xf", zip, "-C", dst]).then(function (r2) { try { fs.unlinkSync(zip); } catch (e) {} return r2.code === 0 && !!ffmpeg(); });
                });
            }
            ffP = tryU(0).then(function (ok) { status(ok ? "Outil vidéo installé." : "Impossible d'installer l'outil vidéo (vérifie ta connexion)."); if (!ok) ffP = null; return ok; });
            return ffP;
        }
        var ffEnc = null;
        function ffmpeg() {
            function find(dir, d) {
                try {
                    var it = fs.readdirSync(dir, { withFileTypes: true }), i;
                    for (i = 0; i < it.length; i++) if (it[i].isFile() && /^ffmpeg\.exe$/i.test(it[i].name)) return path.join(dir, it[i].name);
                    if (d < 4) for (i = 0; i < it.length; i++) if (it[i].isDirectory()) { var r = find(path.join(dir, it[i].name), d + 1); if (r) return r; }
                } catch (e) {}
                return null;
            }
            return find(path.join(ROOT, "whisper", "ffmpeg"), 0);
        }
        function run(exe, args, onErr) {
            return new Promise(function (res) {
                var err = "", out = "", p;
                try { p = cp.spawn(exe, args, { windowsHide: true }); } catch (e) { res({ code: -1, err: String(e) }); return; }
                try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e2) {}
                p.stdout.on("data", function (d) { out += d; }); p.stderr.on("data", function (d) { d = String(d); err += d; if (onErr) onErr(d, err); });
                p.on("error", function (e) { res({ code: -1, err: String(e) }); }); p.on("close", function (c) { res({ code: c, out: out, err: err }); });
            });
        }
        function encoder(ff) {
            if (ffEnc) return Promise.resolve(ffEnc);
            return run(ff, ["-hide_banner", "-encoders"]).then(function (r) {
                var t = String(r.out || "") + String(r.err || "");
                if (/\blibvpx\b/.test(t)) ffEnc = { ext: ".webm", a: ["-c:v", "libvpx", "-b:v", "10M", "-g", "8", "-deadline", "realtime", "-cpu-used", "16", "-threads", "8", "-auto-alt-ref", "0", "-lag-in-frames", "0", "-pix_fmt", "yuv420p"] };
                else if (/\blibx264\b/.test(t)) ffEnc = { ext: ".mp4", a: ["-c:v", "libx264", "-preset", "ultrafast", "-tune", "fastdecode", "-crf", "20", "-g", "8", "-pix_fmt", "yuv420p"] };
                else if (/\blibopenh264\b/.test(t)) ffEnc = { ext: ".mp4", a: ["-c:v", "libopenh264", "-b:v", "12M", "-g", "8", "-pix_fmt", "yuv420p"] };
                else if (/\bh264_mf\b/.test(t)) ffEnc = { ext: ".mp4", a: ["-c:v", "h264_mf", "-b:v", "12M", "-g", "8", "-pix_fmt", "nv12"] };
                else ffEnc = { none: true };
                return ffEnc;
            });
        }
        var pxBusy = {}, pxQ = Promise.resolve();
        function proxyFor(c, hq) {
            var ff = (fs && cp) ? ffmpeg() : null;
            if (!ff) return (fs && cp) ? getFF().then(function (k) { return k ? proxyFor(c, hq) : null; }) : Promise.resolve(null);
            var st; try { st = fs.statSync(c.path); } catch (e) { return Promise.resolve(null); }
            var key = nodeRequire("crypto").createHash("sha1").update((hq ? "v5h|" : "v5l|") + c.path + "|" + st.size + "|" + st.mtimeMs).digest("hex").slice(0, 16);
            if (pxBusy[key]) return pxBusy[key];
            var dir = path.join(ROOT, "proxies");
            var job = encoder(ff).then(function (enc) {
                if (enc.none) return null;
                var out = path.join(dir, key + enc.ext);
                if (fs.existsSync(out)) return out;
                fs.mkdirSync(dir, { recursive: true });
                var dur = 0;
                function prog(d, all) {
                    if (!dur) { var m0 = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(all); if (m0) dur = +m0[1] * 3600 + +m0[2] * 60 + parseFloat(m0[3]); }
                    var m1 = /time=(\d+):(\d+):(\d+(?:\.\d+)?)/g, m, last = null; while ((m = m1.exec(d))) last = m;
                    if (last && dur && dlgClip === c) $("vlProxy").textContent = (hq ? "Passage en HD… " : "Préparation de l'aperçu… ") + Math.min(99, Math.round((+last[1] * 3600 + +last[2] * 60 + parseFloat(last[3])) / dur * 100)) + " %";
                }
                if (dlgClip === c && !hq) $("vlProxy").textContent = "Préparation de l'aperçu…";
                var part = out + ".part" + enc.ext;
                return run(ff, ["-hide_banner", "-y", "-hwaccel", "auto", "-i", c.path, "-an", "-sn", "-vf", hq ? "scale=-2:'min(1080,ih)'" : "scale=-2:'min(360,ih)':flags=fast_bilinear"].concat(hq ? enc.a : enc.a.map(function (x) { return x === "10M" ? "2M" : x === "12M" ? "3M" : x === "20" ? "30" : x; }), [part]), prog).then(function (r) {
                    var m = /(\d+(?:\.\d+)?) fps/.exec(r.err || ""); if (m) c.fps = parseFloat(m[1]);
                    if (r.code !== 0) { try { fs.unlinkSync(part); } catch (e) {} return null; }
                    fs.renameSync(part, out);
                    return out;
                });
            }).catch(function () { return null; });
            pxBusy[key] = job;
            job.then(function () { delete pxBusy[key]; });
            return job;
        }
        function prebuild(list) {
            var done = {};
            list.forEach(function (c) { pxQ = pxQ.then(function () { return proxyFor(c, false).then(function () { if (c.fps) save(); }); }); });
        }
        function aeProxyPath(c) {
            try { var st = fs.statSync(c.path); return path.join(ROOT, "aeproxy", nodeRequire("crypto").createHash("sha1").update("ae1|" + c.path + "|" + st.size + "|" + st.mtimeMs).digest("hex").slice(0, 16) + ".mov"); } catch (e) { return null; }
        }
        var aeBusy = {};
        function aeProxy(c) {
            var ff = (fs && cp) ? ffmpeg() : null, out = aeProxyPath(c);
            if (!ff || !out || fs.existsSync(out)) return Promise.resolve(out);
            if (aeBusy[out]) return aeBusy[out];
            try { fs.mkdirSync(path.dirname(out), { recursive: true }); } catch (e) {}
            var part = out.replace(/\.mov$/, ".part.mov");
            var job = run(ff, ["-hide_banner", "-y", "-threads", "2", "-i", c.path, "-an", "-sn", "-vf", "scale=-2:'min(540,ih)'", "-c:v", "prores_ks", "-profile:v", "0", "-pix_fmt", "yuv422p10le", "-threads", "2", part]).then(function (r) {
                if (r.code !== 0) { try { fs.unlinkSync(part); } catch (e2) {} return null; }
                fs.renameSync(part, out); return out;
            });
            aeBusy[out] = job; job.then(function () { delete aeBusy[out]; });
            return job;
        }

        function vid() { return $("vlVid"); }
        function fmt(t) { return (Math.round(t * 100) / 100).toFixed(2) + " s"; }
        function curF() { return Math.max(0, Math.floor((vid().currentTime || 0) * fps + 0.02)); }
        function fT(f) { return Math.round(f / fps * 1000000) / 1000000; }
        function seekF(f) { var v = vid(); v.currentTime = Math.max(0, Math.min((v.duration || 1e9) - 0.001, (f + 0.5) / fps)); }
        function seekT(t) { seekF(Math.round((t || 0) * fps)); }
        function syncTime() {
            var v = vid(), d = v.duration || 0, f = curF();
            $("vlTime").textContent = fmt(v.currentTime || 0) + " / " + fmt(d) + "  ·  image " + f;
            if (d) $("vlSeek").value = Math.round((v.currentTime / d) * 1000);
        }
        function step(n) { var v = vid(); v.pause(); $("vlPlay").textContent = "▶"; seekF(curF() + n); syncTime(); }
        function drawPts() {
            var box = $("vlPts"); box.innerHTML = "";
            dlgPts.forEach(function (t, i) {
                var b = document.createElement("button"); b.className = "ed-chip"; b.textContent = (i + 1) + " · " + fmt(t); b.title = "Aller à cette image";
                b.onclick = function () { var v = vid(); v.pause(); $("vlPlay").textContent = "▶"; seekT(t); syncTime(); };
                box.appendChild(b);
            });
            $("vlUndoPt").disabled = !dlgPts.length;
        }
        function bezAt(s, u) { var a = 3 * (1 - u) * (1 - u) * u, b = 3 * (1 - u) * u * u, c = u * u * u; return [a * s[0] + b * s[2] + c, a * s[1] + b * s[3] + c]; }
        function drawGraph() {
            var cv = $("vlGraph"); if (!cv.offsetParent) return;
            var f = fitCanvas(cv), g = f.g, W = f.w, H = f.h, P = 10;
            g.clearRect(0, 0, W, H);
            g.strokeStyle = "rgba(255,255,255,.06)"; g.lineWidth = 1;
            for (var k = 1; k < 4; k++) { g.beginPath(); g.moveTo(P, P + (H - 2 * P) * k / 4); g.lineTo(W - P, P + (H - 2 * P) * k / 4); g.stroke(); }
            g.setLineDash([3, 4]); g.strokeStyle = "rgba(255,255,255,.25)"; g.beginPath(); g.moveTo(P, H - P); g.lineTo(W - P, H - P); g.stroke(); g.setLineDash([]);
            var pts = dlgPts, n = pts.length;
            if (n < 2) { g.fillStyle = "#8d8d96"; g.font = "11px Segoe UI, sans-serif"; g.textAlign = "center"; g.fillText(n ? "Ajoute encore un point" : "Place tes points avec « + Point ici »", W / 2, H / 2); return; }
            var lo = Math.min.apply(null, pts), hi = Math.max.apply(null, pts), span = (hi - lo) || 1;
            var pen = endOff() !== null && n >= 3 ? 0.85 : null;
            function X(i) { var u = pen === null ? i / (n - 1) : (i === n - 1 ? 1 : pen * i / (n - 2)); return P + (W - 2 * P) * u; }
            function Y(v) { return H - P - (H - 2 * P) * (v - lo) / span; }
            var c = curCurve(), acc = getComputedStyle(document.body).getPropertyValue("--acc-rgb").trim() || "200,190,255";
            g.strokeStyle = "rgb(" + acc + ")"; g.lineWidth = 1.6; g.beginPath(); g.moveTo(X(0), Y(pts[0]));
            for (var i = 0; i < n - 1; i++) {
                var s = c ? c.segs[i % c.segs.length] : [0.33, 0.33, 0.67, 0.67];
                for (var u = 1; u <= 24; u++) { var q = bezAt(s, u / 24); g.lineTo(X(i) + (X(i + 1) - X(i)) * q[0], Y(pts[i]) + (Y(pts[i + 1]) - Y(pts[i])) * q[1]); }
            }
            g.stroke();
            for (i = 0; i < n; i++) { g.fillStyle = "#fff"; g.beginPath(); g.arc(X(i), Y(pts[i]), 3.5, 0, Math.PI * 2); g.fill(); }
        }
        function drawTags() {
            var box = $("vlTags"); box.innerHTML = "";
            CATS.forEach(function (t) {
                var b = document.createElement("button"); b.className = "ed-chip" + (dlgTags[t] ? " on" : ""); b.textContent = t;
                b.onclick = function () { if (dlgTags[t]) delete dlgTags[t]; else dlgTags[t] = true; drawTags(); };
                box.appendChild(b);
            });
        }
        function fillCutSelect(sel) {
            var s = $("vlCut"); s.innerHTML = '<option value="">— sans couteau —</option>';
            data.cuts.map(function (k) { return { k: k, p: cutPath(k.id) }; }).sort(function (a, b) { return cmpN(a.p, b.p); }).forEach(function (e) { var o = document.createElement("option"); o.value = e.k.id; o.textContent = e.p + (e.k.cat ? "  (" + e.k.cat + ")" : ""); s.appendChild(o); });
            var o2 = document.createElement("option"); o2.value = "__new"; o2.textContent = "+ Nouveau couteau…"; s.appendChild(o2);
            s.value = sel && cutName(sel) ? sel : "";
        }
        function curCat() { return filter !== "TOUT" ? filter : null; }
        function askCut(name) {
            var opts = [{ value: "", label: "— Aucune catégorie —" }].concat(CATS.map(function (c) { return { value: c, label: c }; }));
            var par = openCut && cutName(openCut) ? openCut : null;
            return modal(par ? "Nouveau dossier dans « " + cutPath(par) + " »" : "Nouveau couteau", { input: name, placeholder: par ? "Nom du sous-dossier" : "Nom (ex : Mystbloom)", select: opts, selectLabel: "Ranger dans", selected: (par && cutObj(par).cat) || curCat() || "" }).then(function (r) {
                if (!r) return null;
                var cat = r.sel || null, id = newCut(r.text, cat, par);
                if (id && cat && filter !== cat && filter !== "TOUT") filter = cat;
                return id ? { id: id, cat: cat } : null;
            });
        }
        function cutObj(id) { for (var i = 0; i < data.cuts.length; i++) if (data.cuts[i].id === id) return data.cuts[i]; return null; }
        function newCut(name, cat, parent) {
            name = String(name || "").replace(/^\s+|\s+$/g, ""); if (!name) return null;
            for (var i = 0; i < data.cuts.length; i++) if (data.cuts[i].name.toLowerCase() === name.toLowerCase() && (data.cuts[i].cat || null) === (cat || null) && (data.cuts[i].parent || null) === (parent || null)) return data.cuts[i].id;
            var k = { id: uid("k"), name: name, cat: cat || null, parent: parent || null }; data.cuts.push(k); sortAll(); save(); return k.id;
        }
        function openDlg(c, newOnes) {
            dlgClip = c || null; dlgNew = newOnes || null;
            dlgTags = {}; ((c && c.tags) || (filter !== "TOUT" ? [filter] : [])).forEach(function (t) { dlgTags[t] = true; });
            dlgPts = (c && c.points) ? c.points.slice() : [];
            fps = (c && c.fps) || 60;
            $("vlDlgTitle").textContent = newOnes ? (newOnes.length + " clip(s) à importer") : c.name;
            $("vlNameRow").classList.toggle("hidden", !!newOnes);
            $("vlDel").classList.toggle("hidden", !!newOnes);
            $("vlName").value = c ? c.name : "";
            $("vlRemap").checked = c ? !!c.remap : true;
            fillCutSelect(c ? c.cut : openCut);
            dlgStart = (c && c.inT) || 0; drawStart();
            var showEd = !newOnes;
            $("vlRemapBox").classList.toggle("hidden", !showEd); modeBoxes();
            $("vlSave").textContent = newOnes ? "Importer" : "Enregistrer";
            var v = vid(); v.pause(); $("vlPlay").textContent = "▶"; $("vlProxy").textContent = "";
            if (showEd) loadVideo(c); else v.removeAttribute("src");
            drawTags(); drawPts();
            $("vlDlg").classList.remove("hidden");
            try { $("vlDlg").querySelector(".vl-dlg").focus(); } catch (e) {}
            requestAnimationFrame(function () { drawGraph(); syncTime(); });
        }
        function loadVideo(c) {
            var v = vid(), bad = false;
            v.onerror = function () { bad = true; if (dlgClip === c) $("vlProxy").textContent = "Préparation de l'aperçu…"; };
            v.onloadedmetadata = function () { if (!v.videoWidth) { bad = true; $("vlProxy").textContent = "Préparation de l'aperçu…"; } };
            v.src = furl(c.path); v.currentTime = c.inT || 0;
            function swap(px, msg) {
                v.onerror = v.onloadedmetadata = null;
                var t = v.currentTime || c.inT || 0, playing = !v.paused;
                v.src = furl(px);
                v.addEventListener("loadedmetadata", function once() { v.removeEventListener("loadedmetadata", once); v.currentTime = t; if (playing) v.play(); syncTime(); });
                $("vlProxy").textContent = msg;
            }
            function hd() { proxyFor(c, true).then(function (px2) { if (dlgClip === c && px2) swap(px2, "Aperçu HD"); else if (dlgClip === c) $("vlProxy").textContent = ""; }); }
            proxyFor(c, false).then(function (px) {
                if (dlgClip !== c) return;
                if (c.fps) { fps = c.fps; save(); }
                if (!px) { $("vlProxy").textContent = bad ? "Aperçu impossible pour cette vidéo." : ""; return; }
                swap(px, "Aperçu prêt");
                hd();
            });
        }
        var dlgStart = 0;
        function modeBoxes() { var r = $("vlRemap").checked; $("vlPtsBox").classList.toggle("hidden", !r); $("vlStartBox").classList.toggle("hidden", r); }
        function drawStart() { $("vlStartLbl").textContent = "Début · " + fmt(dlgStart); }
        function closeDlg() { var v = vid(); v.pause(); v.removeAttribute("src"); try { v.load(); } catch (e) {} $("vlDlg").classList.add("hidden"); dlgClip = null; dlgNew = null; }
        function saveDlg() {
            var tags = CATS.filter(function (t) { return dlgTags[t]; }), remap = $("vlRemap").checked, cut = $("vlCut").value || null;
            if (cut === "__new") cut = null;
            var ko = cutObj(cut); if (ko && ko.cat && tags.indexOf(ko.cat) < 0) tags.push(ko.cat);
            if (dlgNew) {
                dlgNew.forEach(function (f) { data.clips.push({ id: uid("v"), name: f.name, path: f.path, tags: tags, cut: cut, remap: remap, points: [] }); });
                save(); var n = dlgNew.length, one = n === 1 ? data.clips[data.clips.length - 1] : null; closeDlg(); render();
                prebuild(data.clips.slice(data.clips.length - n));
                status(n + " clip(s) ajouté(s)." + (remap ? " Double clic sur un clip pour placer ses points." : ""));
                if (one && remap) openDlg(one);
                return;
            }
            var c = dlgClip; if (!c) return closeDlg();
            c.name = $("vlName").value.replace(/^\s+|\s+$/g, "") || c.name; c.tags = tags; c.remap = remap; c.cut = cut;
            c.points = dlgPts.slice();
            if (!remap) c.inT = dlgStart;
            if (remap && dlgPts.length < 2) { modal("Place au moins 2 points (ex : début, moment voulu, reverse).", { cancel: false }); return; }
            save(); closeDlg(); render(); status("« " + c.name + " » enregistré.");
        }

        function droppedPaths(e) {
            var out = [], dt = e.dataTransfer, i;
            for (i = 0; i < (dt.files || []).length; i++) if (dt.files[i].path) out.push(dt.files[i].path);
            if (!out.length) {
                var uris = (dt.getData("text/uri-list") || dt.getData("text/plain") || "").split(/\r?\n/);
                uris.forEach(function (u) { u = u.trim(); if (/^file:/i.test(u)) { try { out.push(decodeURIComponent(u.replace(/^file:\/{2,3}/i, "")).replace(/\//g, "\\")); } catch (x) {} } });
            }
            return out.filter(function (p) { return /\.(mp4|mov|mkv|avi|webm|m4v)$/i.test(p); });
        }

        function analyzeDash(file, onProg) {
            return new Promise(function (resolve, reject) {
                var ff = ffmpeg(); if (!ff) { getFF().then(function (k) { if (k) analyzeDash(file, onProg).then(resolve, reject); else reject(new Error("ffmpeg introuvable")); }); return; }
                var W = 320, H = 180, FS = W * H * 3, chunks = [], have = 0, E = [], cy = [], S = [], df = [], prev = null, snaps = {}, fpsV = 60, dur = 0, err = "";
                var p; try { p = cp.spawn(ff, ["-hide_banner", "-hwaccel", "auto", "-i", file, "-an", "-sn", "-vf", "scale=" + W + ":" + H + ":flags=fast_bilinear,format=rgb24", "-f", "rawvideo", "pipe:1"], { windowsHide: true }); } catch (e) { reject(e); return; }
                try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e2) {}
                p.stderr.on("data", function (d) {
                    err += d; if (err.length > 20000) err = err.slice(-8000);
                    if (!dur) { var m0 = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(err); if (m0) dur = +m0[1] * 3600 + +m0[2] * 60 + parseFloat(m0[3]); }
                    var mf = /(\d+(?:\.\d+)?) fps/.exec(err); if (mf) fpsV = parseFloat(mf[1]);
                });
                function cyan(b, i, strict) {
                    var r = b[i], g = b[i + 1], bl = b[i + 2];
                    if (bl <= 140 || g <= 140) return false;
                    var mn = g < bl ? g : bl, mx = g > bl ? g : bl;
                    return r < 0.6 * mn && (!strict || (mx - r) / mx > 0.35);
                }
                function frame(b) {
                    var n = 0, x, y, i, s, k;
                    for (y = 40; y < 170; y++) {
                        for (x = 0; x < 48; x++) if (cyan(b, (y * W + x) * 3, false)) n++;
                        for (x = 272; x < 320; x++) if (cyan(b, (y * W + x) * 3, false)) n++;
                    }
                    E.push(n / (130 * 48) * 1000);
                    n = 0;
                    for (y = 90; y < 180; y += 2) for (x = 80; x < 300; x += 2) if (cyan(b, (y * W + x) * 3, true)) n++;
                    cy.push(n / (45 * 110) * 1000);
                    s = 0;
                    for (y = 30; y < 150; y += 2) for (x = 60; x < 258; x += 2) {
                        i = (y * W + x) * 3; var l0 = b[i] + b[i + 1] + b[i + 2];
                        s += Math.abs(l0 - (b[i + 6] + b[i + 7] + b[i + 8])) + Math.abs(l0 - (b[i + W * 6] + b[i + W * 6 + 1] + b[i + W * 6 + 2]));
                    }
                    S.push(s / (60 * 99 * 6));
                    var nf = E.length - 1, sl = S.slice(Math.max(0, nf - 10), nf).sort(function (u, v) { return u - v; }), med = sl.length ? sl[sl.length >> 1] : 0;
                    if (E[nf] >= 5 || cy[nf] >= 6 || (med && S[nf] <= 0.75 * med)) {
                        var im = new Uint8ClampedArray(96 * 54 * 4), xi, yi, o2 = 0;
                        for (yi = 0; yi < 54; yi++) for (xi = 0; xi < 96; xi++) { i = ((yi * 10 / 3 | 0) * W + (xi * 10 / 3 | 0)) * 3; im[o2++] = b[i]; im[o2++] = b[i + 1]; im[o2++] = b[i + 2]; im[o2++] = 255; }
                        snaps[nf] = im;
                    }
                    var gr = new Float32Array(32 * 18), yy, xx;
                    k = 0;
                    for (y = 0; y < 18; y++) for (x = 0; x < 32; x++) {
                        s = 0;
                        for (yy = 0; yy < 10; yy += 3) for (xx = 0; xx < 10; xx += 3) { i = ((y * 10 + yy) * W + (x * 10 + xx)) * 3; s += b[i] * 0.3 + b[i + 1] * 0.59 + b[i + 2] * 0.11; }
                        gr[k++] = s / 16;
                    }
                    if (prev) { s = 0; for (k = 0; k < gr.length; k++) s += Math.abs(gr[k] - prev[k]); df.push(s / gr.length); } else df.push(0);
                    prev = gr;
                }
                p.stdout.on("data", function (d) {
                    chunks.push(d); have += d.length;
                    if (have < FS) return;
                    var all = Buffer.concat(chunks, have), o = 0;
                    while (all.length - o >= FS) { frame(all.subarray(o, o + FS)); o += FS; }
                    var rest = all.subarray(o); chunks = rest.length ? [Buffer.from(rest)] : []; have = rest.length;
                    if (onProg && dur && E.length % 30 === 0) onProg(Math.min(99, Math.round(E.length / fpsV / dur * 100)));
                });
                p.on("error", reject);
                p.on("close", function () {
                    var n = E.length, f = fpsV, i, j, q;
                    if (n < 10) { reject(new Error("vidéo illisible")); return; }
                    var maxL = Math.max(2, Math.round(f * 0.067)), pre = Math.max(2, Math.round(f * 0.067)), w = Math.max(2, Math.round(f / 30)), cand = [], s0 = -1;
                    for (i = 1; i < n; i++) {
                        if (E[i] >= 5) { if (s0 < 0) s0 = i; }
                        else if (s0 >= 0) {
                            var pk = 0, before = 0;
                            for (j = s0; j < i; j++) if (E[j] > pk) pk = E[j];
                            for (j = Math.max(0, s0 - pre); j < s0; j++) if (E[j] > before) before = E[j];
                            if (i - s0 <= maxL && before < 5 && pk >= 10) cand.push([s0, pk]);
                            s0 = -1;
                        }
                    }
                    for (j = w; j < n - w; j++) {
                        var a1 = 0, b1 = 0;
                        for (q = 0; q < w; q++) { a1 += cy[j + q]; b1 += cy[j - 1 - q]; }
                        var rise = (a1 - b1) / w;
                        if (rise >= 8 && cy[j] >= 6 && cy[j - 1] < cy[j]) cand.push([j, rise]);
                    }
                    cand.sort(function (u, v) { return v[1] - u[1]; });
                    var ev = [], gap = f * 0.5;
                    cand.forEach(function (c) { for (var e = 0; e < ev.length; e++) if (Math.abs(ev[e] - c[0]) <= gap) return; ev.push(c[0]); });
                    ev.sort(function (u, v) { return u - v; });
                    var extra = [];
                    for (i = 10; i < n - 3; i++) {
                        var sl2 = S.slice(i - 10, i).sort(function (u, v) { return u - v; }), md = sl2[5];
                        if (md && S[i] <= 0.75 * md && S[i + 1] <= 0.83 * md && snaps[i]) {
                            var far = true;
                            for (q = 0; q < ev.length; q++) if (Math.abs(ev[q] - i) < f * 0.45) { far = false; break; }
                            for (q = 0; q < extra.length; q++) if (Math.abs(extra[q] - i) < f * 0.45) { far = false; break; }
                            if (far) extra.push(i);
                        }
                    }
                    var cuts = [];
                    for (i = 2; i < n - 2; i++) {
                        var loc = df.slice(Math.max(1, i - 6), i - 1).concat(df.slice(i + 2, i + 7)).sort(function (u, v) { return u - v; });
                        var base = (loc[loc.length >> 1] || 0) + 1;
                        if (df[i] > 14 && df[i] > 4 * base && df[i + 1] < 0.5 * df[i]) cuts.push(i);
                    }
                    var all2 = ev.map(function (e) { return { i: e, on: true }; }).concat(extra.map(function (e) { return { i: e, on: false }; })).sort(function (u, v) { return u.i - v.i; });
                    var segs = all2.map(function (o3, k2) {
                        var e = o3.i, end = k2 + 1 < all2.length ? all2[k2 + 1].i - Math.round(f * 0.25) : n;
                        for (var c = 0; c < cuts.length; c++) if (cuts[c] > e + f * 0.15) { end = Math.min(end, cuts[c]); break; }
                        return { a: e / f, b: Math.max(e + 2, end) / f, dash: e / f, on: o3.on, img: snaps[e] || null };
                    });
                    resolve({ fps: f, segs: segs });
                });
            });
        }
        function review(segs) {
            return new Promise(function (resolve) {
                var grid = $("vlRevGrid"); grid.innerHTML = "";
                function count() { var n = segs.filter(function (x) { return x.on; }).length; $("vlRevOk").textContent = "Créer " + n + " clip" + (n > 1 ? "s" : ""); $("vlRevOk").disabled = !n; }
                segs.forEach(function (sg) {
                    var d = document.createElement("button"); d.className = "vl-rev-it" + (sg.on ? " on" : "");
                    var cv = document.createElement("canvas"); cv.width = 96; cv.height = 54;
                    if (sg.img) cv.getContext("2d").putImageData(new ImageData(sg.img, 96, 54), 0, 0);
                    var t = document.createElement("span"); t.textContent = (Math.round(sg.dash * 100) / 100).toFixed(2) + " s";
                    d.appendChild(cv); d.appendChild(t);
                    d.onclick = function () { sg.on = !sg.on; d.classList.toggle("on", sg.on); count(); };
                    grid.appendChild(d);
                });
                count();
                $("vlReview").classList.remove("hidden");
                function done(v) { $("vlReview").classList.add("hidden"); grid.innerHTML = ""; resolve(v); }
                $("vlRevCancel").onclick = function () { done(null); };
                $("vlRevOk").onclick = function () { done(segs.filter(function (x) { return x.on; })); };
            });
        }
        function splitCompil() {
            if (!fs || !cp) return;
            host("valoPick").then(function (r) {
                if (!r || !r.ok || !r.data || !r.data.length) return;
                var src = r.data[0];
                status("Analyse de « " + src.name + " »… 0 %");
                analyzeDash(src.path, function (pc) { status("Analyse de « " + src.name + " »… " + pc + " %"); }).then(function (res) {
                    if (!res.segs.length) { modal("Aucun dash trouvé dans cette vidéo.", { cancel: false }); status(""); return; }
                    status("");
                    review(res.segs).then(function (found) {
                    if (!found || !found.length) return;
                    var opts = [{ value: "", label: "— Sans couteau —" }].concat(data.cuts.map(function (k) { return { value: k.id, label: k.name + (k.cat ? "  (" + k.cat + ")" : "") }; }));
                    modal(found.length + " dash trouvés dans « " + src.name + " ».", { input: src.name, placeholder: "Nom des clips", select: opts, selectLabel: "Ranger dans", selected: openCut || "" }).then(function (v) {
                        if (!v) { status(""); return; }
                        var ko = cutObj(v.sel || null), tags = ko && ko.cat ? [ko.cat] : (filter !== "TOUT" ? [filter] : []), base = String(v.text || src.name).replace(/^\s+|\s+$/g, "") || src.name;
                        found.forEach(function (s, i) {
                            data.clips.push({ id: uid("v"), name: base + " " + (i + 1), path: src.path, tags: tags.slice(), cut: ko ? ko.id : null, remap: false, points: [], inT: Math.round(s.dash * 1000) / 1000, outT: Math.round((s.b - 1 / res.fps) * 1000) / 1000, fps: res.fps });
                        });
                        save(); render(); status(found.length + " clips créés, chacun commence pile au dash.");
                        prebuild([data.clips[data.clips.length - 1]]);
                    });
                    });
                }, function (e) { status(""); modal("Analyse impossible : " + (e && e.message ? e.message : e), { cancel: false }); });
            });
        }
        function init() {
            if (!fs) { $("vlList").innerHTML = '<div class="fx-empty">Cette page a besoin de Node.js.</div>'; return; }
            load();
            try { var vw = JSON.parse(localStorage.getItem("aura.vlView") || "{}"); if (vw.f && (vw.f === "TOUT" || CATS.indexOf(vw.f) >= 0)) filter = vw.f; if (vw.k && cutName(vw.k)) openCut = vw.k; } catch (e3) {}
            render();
            try { curId = localStorage.getItem("aura.vlCurve") || ""; } catch (e) {}
            $("vlCurveBtn").onclick = function (e) { e.stopPropagation(); openPop($("vlCurvePop").classList.contains("hidden")); };
            document.addEventListener("click", function (e) { if (!e.target.closest || !e.target.closest("#vlCurvePop")) openPop(false); });
            $("vlImport").onclick = function () {
                host("valoPick").then(function (r) { if (r && r.ok && r.data && r.data.length) openDlg(null, r.data); });
            };
            var sT = 0;
            $("vlSearch").addEventListener("input", function () { var el = this; $("vlSearchClr").classList.toggle("hidden", !el.value); clearTimeout(sT); sT = setTimeout(function () { openCut = null; query = el.value.replace(/^\s+|\s+$/g, ""); render(); }, 150); });
            $("vlSearchClr").onclick = function () { $("vlSearch").value = ""; query = ""; this.classList.add("hidden"); render(); $("vlSearch").focus(); };
            $("vlNewCut").onclick = function () {
                askCut(query || "").then(function (r) { if (r && r.id) { render(); status("Dossier créé" + (r.cat ? " dans « " + r.cat + " »" : "") + ". Clic droit dessus pour le renommer."); } });
            };
            $("vlTrash").onclick = function () { setClipDel(!clipDel); };
            $("vlCompil").onclick = splitCompil;
            $("vlPin").onclick = function () { host("valoPin").then(function (r) { showResult(r); }); };
            var tabV = document.querySelector('.tab[data-page="valo"]'); if (tabV) tabV.addEventListener("click", refreshUsed);

            document.addEventListener("keydown", function (e) { if (e.key === "Escape" && Object.keys(msel).length && $("vlDlg").classList.contains("hidden")) { msel = {}; [].forEach.call(document.querySelectorAll(".vl-msel"), function (x) { x.classList.remove("vl-msel"); }); status(""); } });
            var lastEnter = 0;
            var poke = function () { if (!$("page-valo").classList.contains("hidden") && $("vlDlg").classList.contains("hidden") && Date.now() - lastEnter > 1500) { lastEnter = Date.now(); refreshUsed(); } };
            document.addEventListener("mouseenter", poke);
            $("page-valo").addEventListener("mousedown", poke);
            refreshUsed();
            $("vlDelCancel").onclick = function () { setClipDel(false); };
            $("vlDelOk").onclick = function () {
                var n = Object.keys(picked).length; if (!n) return;
                modal("Retirer " + n + " clip(s) ? (les fichiers vidéo ne sont pas supprimés)").then(function (yes) {
                    if (!yes) return;
                    data.clips = data.clips.filter(function (c) { return !picked[c.id]; }); save(); setClipDel(false); status(n + " clip(s) retiré(s).");
                });
            };
            $("vlCut").onchange = function () {
                if (this.value !== "__new") return;
                var s = this;
                askCut("").then(function (r) { var id = r && r.id; fillCutSelect(id); if (id) render(); s.value = id || ""; });
            };
            var zone = $("vlCard");
            zone.addEventListener("dragover", function (e) { e.preventDefault(); if (dragCat === null && !dragClip) zone.classList.add("drop"); });
            zone.addEventListener("dragleave", function (e) { if (e.target === zone) zone.classList.remove("drop"); });
            zone.addEventListener("drop", function (e) {
                e.preventDefault(); e.stopPropagation(); zone.classList.remove("drop");
                if (dragClip) { dragClip = null; return; }
                if (dragCat !== null) { dragCat = null; return; }
                var ps = droppedPaths(e);
                if (!ps.length) { status("Glisse des fichiers vidéo (mp4, mov…)."); return; }
                openDlg(null, ps.map(function (p) { return { path: p, name: path.basename(p).replace(/\.[^.]+$/, "") }; }));
            });
            var asY = -1, asRaf = 0;
            function asStep() {
                asRaf = 0;
                if (asY < 0 || (!dragClip && dragCat === null)) return;
                var sc = $("scroller"); if (!sc) return;
                var r = sc.getBoundingClientRect(), zone = Math.min(80, r.height / 4), v = 0;
                if (asY < r.top + zone) v = -Math.ceil(18 * (1 - Math.max(0, asY - r.top) / zone));
                else if (asY > r.bottom - zone) v = Math.ceil(18 * (1 - Math.max(0, r.bottom - asY) / zone));
                if (v) { sc.scrollTop += v; asRaf = requestAnimationFrame(asStep); }
            }
            document.addEventListener("dragover", function (e) { e.preventDefault(); asY = e.clientY; if (!asRaf && (dragClip || dragCat !== null)) asRaf = requestAnimationFrame(asStep); }, true);
            document.addEventListener("dragend", function () { asY = -1; }, true);
            document.addEventListener("drop", function (e) {
                e.preventDefault();
                if (dragCat !== null || dragClip) { dragCat = null; dragClip = null; return; }
                var pg = $("page-valo");
                if (!pg || pg.classList.contains("hidden") || !pg.offsetParent) return;
                var ps = droppedPaths(e);
                if (ps.length) openDlg(null, ps.map(function (p) { return { path: p, name: path.basename(p).replace(/\.[^.]+$/, "") }; }));
            });
            $("vlRemap").onchange = function () {
                modeBoxes();
                if (!this.checked && dlgPts.length) { dlgStart = Math.round(dlgPts[0] * 1000) / 1000; drawStart(); try { var vv = vid(); vv.pause(); seekT(dlgStart); syncTime(); } catch (eS) {} }
                if (this.checked) requestAnimationFrame(drawGraph);
            };
            var v = vid();
            v.addEventListener("timeupdate", syncTime); v.addEventListener("loadedmetadata", syncTime);
            try { var eo = localStorage.getItem("aura.vlEndOff"); if (eo === "off") $("vlEndAuto").checked = false; else if (eo !== null) $("vlEndOff").value = eo; } catch (e) {}
            try { if (localStorage.getItem("aura.vlRev") === "0") $("vlRev").checked = false; } catch (e) {}
            try { if (localStorage.getItem("aura.vlRmOn") === "0") $("vlRmOn").checked = false; } catch (e) {}
            revUi(); rmUi();
            $("vlRmOn").onchange = function () { try { localStorage.setItem("aura.vlRmOn", this.checked ? "1" : "0"); } catch (e) {} rmUi(); status(this.checked ? "Les clips seront posés avec le time remap." : "Les clips seront posés sans time remap, à partir de la 1re keyframe, sans frame blending."); };
            $("vlRev").onchange = function () { try { localStorage.setItem("aura.vlRev", this.checked ? "1" : "0"); } catch (e) {} revUi(); status(this.checked ? "Les clips seront posés avec le reverse (3 keyframes)." : "Les clips seront posés sans le reverse (2 keyframes)."); };
            $("vlEndAuto").onchange = $("vlEndOff").onchange = function () { try { localStorage.setItem("aura.vlEndOff", $("vlEndAuto").checked ? String(endOff()) : "off"); } catch (e) {} render(); }; v.addEventListener("seeked", syncTime);
            v.addEventListener("ended", function () { $("vlPlay").textContent = "▶"; });
            $("vlSeek").oninput = function () { if (v.duration) { v.currentTime = v.duration * this.value / 1000; syncTime(); } };
            $("vlPlay").onclick = function () { if (v.paused) { v.play(); this.textContent = "❚❚"; } else { v.pause(); this.textContent = "▶"; } };
            $("vlPrev").onclick = function () { step(-1); };
            $("vlNext").onclick = function () { step(1); };
            $("vlDlg").addEventListener("keydown", function (e) {
                if (e.key === "Escape") { e.preventDefault(); closeDlg(); return; }
                if (e.key === "Enter" && e.target.tagName !== "BUTTON" && e.target.tagName !== "SELECT") { e.preventDefault(); saveDlg(); return; }
                if (e.target.tagName === "INPUT" && e.target.type === "text") return;
                if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); } else if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
                else if (e.key === " ") { e.preventDefault(); $("vlPlay").click(); }
            });
            $("vlAddPt").onclick = function () {
                v.pause(); var t = fT(curF());
                if (dlgPts.length && Math.abs(dlgPts[dlgPts.length - 1] - t) < 0.5 / fps) { status("Ce point est déjà placé."); return; }
                dlgPts.push(t); drawPts(); drawGraph();
            };
            $("vlSetStart").onclick = function () { v.pause(); dlgStart = fT(curF()); drawStart(); };
            $("vlStartLbl").onclick = function () { v.pause(); $("vlPlay").textContent = "▶"; seekT(dlgStart); syncTime(); };
            $("vlUndoPt").onclick = function () { dlgPts.pop(); drawPts(); drawGraph(); };
            $("vlCancel").onclick = closeDlg;
            $("vlSave").onclick = saveDlg;
            $("vlDel").onclick = function () {
                var c = dlgClip; if (!c) return;
                modal("Retirer « " + c.name + " » des clips ? (le fichier vidéo n'est pas supprimé)").then(function (yes) {
                    if (!yes) return;
                    data.clips = data.clips.filter(function (x) { return x !== c; }); save(); closeDlg(); render();
                });
            };
        }
        return { init: init, curves: fillCurves };
    })();
    Valo.init();

    Theme.init();
    evalRaw("typeof AuraAPI").then(function (t) { return String(t) === "undefined" ? loadHost() : null; }, function () { return loadHost(); }).then(function () {
        refreshPresets();
        loadLib();
    });
    refreshFields();
    var startPage = "tools";
    try { startPage = localStorage.getItem("aura.page") || "tools"; } catch (e) {}
    showPage(startPage);
    showNotes();
    setTimeout(checkUpdate, 800);

    (function () {
        var t = 0;
        function idle(on) { clearTimeout(t); if (on) t = setTimeout(function () { document.body.classList.add("idle"); }, 1500); else document.body.classList.remove("idle"); }
        window.addEventListener("blur", function () { idle(true); });
        window.addEventListener("focus", function () { idle(false); });
        document.addEventListener("mouseleave", function () { idle(true); });
        document.addEventListener("mouseenter", function () { idle(false); });
        document.addEventListener("visibilitychange", function () { idle(document.hidden); });
        document.addEventListener("mousemove", function () { if (document.body.classList.contains("idle") || t) idle(false); t = 0; }, { passive: true });
        idle(true);
    })();
})();
