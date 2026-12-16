(function (G) {
    function trim(s) {
        return String(s).replace(/^\s+|\s+$/g, "");
    }

    // Paroles envoyées à l'IA comme indice : on garde TOUT (coréen, accents...) car le texte passe
    // par un fichier UTF-8. On coupe vers ~200 jetons, car whisper ne garde que la fin d'un indice trop long.
    function promptFromLyrics(text) {
        var s = trim(String(text || "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " "));
        var est = 0, i;
        for (i = 0; i < s.length; i++) {
            var c = s.charCodeAt(i);
            est += (c >= 0x1100) ? 1.6 : (c > 127 ? 0.6 : 0.28);
            if (est > 200) break;
        }
        if (i < s.length) s = s.substring(0, i).replace(/\s+\S*$/, "");
        return s;
    }

    function unescapeJsonText(s) {
        return s.replace(/\\u([0-9a-fA-F]{4})/g, function (a, h) { return String.fromCharCode(parseInt(h, 16)); })
            .replace(/\\n/g, " ").replace(/\\t/g, " ").replace(/\\"/g, "\"").replace(/\\\//g, "/").replace(/\\\\/g, "\\");
    }

    function cleanWord(w) {
        w = trim(w);
        if (!w || /[\[\]\(\)\*♪♫\uFFFD]/.test(w)) return "";
        try { w = w.replace(new RegExp("^[^\\p{L}\\p{N}']+|[^\\p{L}\\p{N}']+$", "gu"), ""); } catch (eU) { w = w.replace(/^[^\wÀ-ÿㄱ-힣']+|[^\wÀ-ÿㄱ-힣']+$/g, ""); }
        return w;
    }

    function firstDtw(chunk) {
        var re = /"text"\s*:\s*"((?:[^"\\]|\\.)*)"((?:(?!"text")[\s\S])*?)"t_dtw"\s*:\s*(-?[\d.]+)/g, m;
        while ((m = re.exec(chunk)) !== null) {
            var tx = unescapeJsonText(m[1]);
            if (/^\s*\[_/.test(tx) || !trim(tx)) continue;
            var t = parseFloat(m[3]);
            return (isNaN(t) || t < 0) ? -1 : t / 100;
        }
        return -1;
    }

    // Mots entendus par whisper (un segment = un mot grâce à -ml 1 -sow). Heure = DTW (alignement
    // sur l'attention du modèle) quand il est cohérent, sinon l'heure du segment.
    function readWhisperWords(txt, offsetSec) {
        txt = String(txt || "");
        var off = offsetSec || 0;
        var re = /"offsets"\s*:\s*\{\s*"from"\s*:\s*(\d+)\s*,\s*"to"\s*:\s*(\d+)\s*\}\s*,\s*"text"\s*:\s*"((?:[^"\\]|\\.)*)"/g;
        var segs = [], m;
        while ((m = re.exec(txt)) !== null) segs.push({ from: parseInt(m[1], 10) / 1000, text: m[3], start: m.index, end: re.lastIndex });
        var words = [], lastD = -1, prevT = -1;
        for (var si = 0; si < segs.length; si++) {
            var sg = segs[si];
            var w = cleanWord(unescapeJsonText(sg.text));
            if (!w) continue;
            var chunk = txt.substring(sg.end, (si + 1 < segs.length) ? segs[si + 1].start : txt.length);
            var pm, pr = /"p"\s*:\s*([\d.]+)/g, ps = 0, pn = 0;
            while ((pm = pr.exec(chunk)) !== null) { ps += parseFloat(pm[1]); pn++; }
            var d = firstDtw(chunk), t = sg.from;
            if (d >= 0 && d > lastD + 0.01 && Math.abs(d - sg.from) <= 1.2) t = d;
            if (d > lastD) lastD = d;
            if (t <= prevT + 0.02) t = prevT + 0.02;
            prevT = t;
            words.push({ t: t + off, w: w, p: pn ? ps / pn : 0.5 });
        }
        return words;
    }

    // ---------- traitement du son (FFT maison, rien à télécharger) ----------
    function makeFFT(N) {
        var lev = 0; while ((1 << lev) < N) lev++;
        var rev = new Uint32Array(N), cs = new Float64Array(N >> 1), sn = new Float64Array(N >> 1), i;
        for (i = 0; i < N; i++) { var r = 0, x = i; for (var b = 0; b < lev; b++) { r = (r << 1) | (x & 1); x >>= 1; } rev[i] = r; }
        for (i = 0; i < (N >> 1); i++) { cs[i] = Math.cos(2 * Math.PI * i / N); sn[i] = -Math.sin(2 * Math.PI * i / N); }
        return function (re, im) {
            var i2, j, k, t;
            for (i2 = 0; i2 < N; i2++) { j = rev[i2]; if (j > i2) { t = re[i2]; re[i2] = re[j]; re[j] = t; t = im[i2]; im[i2] = im[j]; im[j] = t; } }
            for (var size = 2; size <= N; size <<= 1) {
                var half = size >> 1, step = N / size;
                for (i2 = 0; i2 < N; i2 += size) {
                    for (j = 0, k = 0; j < half; j++, k += step) {
                        var a = i2 + j, b2 = a + half;
                        var tr = re[b2] * cs[k] - im[b2] * sn[k], ti = re[b2] * sn[k] + im[b2] * cs[k];
                        re[b2] = re[a] - tr; im[b2] = im[a] - ti;
                        re[a] += tr; im[a] += ti;
                    }
                }
            }
        };
    }

    function hann(N) {
        var w = new Float64Array(N);
        for (var i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
        return w;
    }

    // pcm : Int16Array stéréo entrelacé. Renvoie la voix isolée (mono Int16) : on ne garde que ce qui
    // est au centre du mixage (même son, même phase à gauche et à droite) = la voix principale.
    function isolateVoice(pcm, sr) {
        var n = Math.floor(pcm.length / 2), N = 1024, hop = 256, H = N >> 1;
        var fft = makeFFT(N), w = hann(N), re = new Float64Array(N), im = new Float64Array(N);
        var out = new Float64Array(n + N), norm = new Float64Array(n + N);
        var kLo = Math.floor(120 * N / sr), kHi = Math.ceil(7500 * N / sr);
        for (var s = -H; s < n; s += hop) {
            var i, k;
            for (i = 0; i < N; i++) {
                var p = s + i;
                if (p >= 0 && p < n) { re[i] = pcm[2 * p] * w[i]; im[i] = pcm[2 * p + 1] * w[i]; } else { re[i] = 0; im[i] = 0; }
            }
            fft(re, im);
            var Mr = new Float64Array(H + 1), Mi = new Float64Array(H + 1);
            for (k = kLo; k <= Math.min(kHi, H); k++) {
                var nk = (N - k) % N;
                var a = re[k], b = im[k], c = re[nk], d = im[nk];
                var Lr = (a + c) / 2, Li = (b - d) / 2, Rr = (b + d) / 2, Ri = (c - a) / 2;
                var cc = (Lr * Rr + Li * Ri) / ((Lr * Lr + Li * Li + Rr * Rr + Ri * Ri) / 2 + 1e-9);
                var m = (cc - 0.55) / 0.4; m = m <= 0 ? 0 : (m >= 1 ? 1 : Math.pow(m, 1.5));
                Mr[k] = (Lr + Rr) / 2 * m; Mi[k] = (Li + Ri) / 2 * m;
            }
            for (k = 0; k < N; k++) {
                if (k <= H) { re[k] = Mr[k]; im[k] = -Mi[k]; } else { re[k] = Mr[N - k]; im[k] = Mi[N - k]; }
            }
            fft(re, im);
            for (i = 0; i < N; i++) {
                var q = s + i;
                if (q < 0 || q >= n) continue;
                out[q] += re[i] / N * w[i];
                norm[q] += w[i] * w[i];
            }
        }
        var peak = 1e-9, j;
        for (j = 0; j < n; j++) { if (norm[j] > 1e-6) out[j] /= norm[j]; var av = Math.abs(out[j]); if (av > peak) peak = av; }
        var g = 29000 / peak, res = new Int16Array(n);
        for (j = 0; j < n; j++) res[j] = Math.max(-32767, Math.min(32767, Math.round(out[j] * g)));
        return res;
    }

    function wavBytes(mono, sr) {
        var buf = new ArrayBuffer(44 + mono.length * 2), v = new DataView(buf);
        function str(o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
        str(0, "RIFF"); v.setUint32(4, 36 + mono.length * 2, true); str(8, "WAVE"); str(12, "fmt ");
        v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true);
        v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data");
        v.setUint32(40, mono.length * 2, true);
        for (var i = 0; i < mono.length; i++) v.setInt16(44 + i * 2, mono[i], true);
        return new Uint8Array(buf);
    }

    // Début des notes chantées : énergie de la voix (centre du mixage, 250-3200 Hz) toutes les 10 ms,
    // puis chaque creux suivi d'une remontée = une attaque possible (t en secondes, s = force en dB).
    function voiceOnsets(pcm, sr, offsetSec) {
        var n = Math.floor(pcm.length / 2), N = 2048, hop = Math.round(sr / 100), H = N >> 1;
        var fft = makeFFT(N), w = hann(N), re = new Float64Array(N), im = new Float64Array(N);
        var kLo = Math.ceil(250 * N / sr), kHi = Math.floor(3200 * N / sr);
        var nf = Math.floor(n / hop) + 1, E = new Float64Array(nf), f, i, k;
        for (f = 0; f < nf; f++) {
            var s = f * hop - H;
            for (i = 0; i < N; i++) {
                var p = s + i;
                if (p >= 0 && p < n) { re[i] = pcm[2 * p] * w[i]; im[i] = pcm[2 * p + 1] * w[i]; } else { re[i] = 0; im[i] = 0; }
            }
            fft(re, im);
            var sum = 0;
            for (k = kLo; k <= kHi; k++) {
                var nk = N - k, a = re[k], b = im[k], c = re[nk], d = im[nk];
                var Lr = (a + c) / 2, Li = (b - d) / 2, Rr = (b + d) / 2, Ri = (c - a) / 2;
                var l2 = Lr * Lr + Li * Li, r2 = Rr * Rr + Ri * Ri;
                var sim = 2 * Math.sqrt(l2 * r2) / (l2 + r2 + 1e-9);
                var wt = (sim - 0.8) / 0.2; if (wt <= 0) continue; if (wt > 1) wt = 1;
                var mr = (Lr + Rr) / 2, mi = (Li + Ri) / 2;
                sum += Math.sqrt(mr * mr + mi * mi) * wt * wt;
            }
            E[f] = 20 * Math.log(sum / N + 1e-6) / Math.LN10;
        }
        var Es = new Float64Array(nf);
        for (f = 0; f < nf; f++) { var a0 = Math.max(0, f - 1), z = Math.min(nf - 1, f + 1), acc = 0; for (k = a0; k <= z; k++) acc += E[k]; Es[f] = acc / (z - a0 + 1); }
        var ons = [];
        for (f = 1; f < nf - 1; f++) {
            var lo = Math.max(0, f - 6), hi = Math.min(nf, f + 7), isMin = true;
            for (k = lo; k < hi; k++) if (Es[k] < Es[f]) { isMin = false; break; }
            if (!isMin) continue;
            var rise = -1e9, pre = -1e9;
            for (k = f; k < Math.min(nf, f + 15); k++) if (Es[k] > rise) rise = Es[k];
            for (k = Math.max(0, f - 25); k <= f; k++) if (Es[k] > pre) pre = Es[k];
            rise -= Es[f]; pre -= Es[f];
            var st = Math.min(rise, pre);
            if (st <= 1.5) continue;
            var j = f, tgt = Es[f] + 0.35 * rise;
            while (j < Math.min(nf - 1, f + 15) && Es[j] < tgt) j++;
            var tt = j * hop / sr + (offsetSec || 0);
            if (ons.length && tt - ons[ons.length - 1].t < 0.05) { if (st > ons[ons.length - 1].s) ons[ons.length - 1] = { t: tt, s: st }; continue; }
            ons.push({ t: tt, s: st });
        }
        // la voix commence déjà au tout début du passage : on garde ce début comme attaque possible
        var head = -1e9, srt = Array.prototype.slice.call(Es).sort(function (x, y) { return x - y; }), med = srt[Math.floor(srt.length / 2)];
        for (f = 0; f < Math.min(nf, 30); f++) if (Es[f] > head) head = Es[f];
        if (head > med - 15 && (!ons.length || ons[0].t - (offsetSec || 0) > 0.15)) ons.unshift({ t: (offsetSec || 0) + 0.02, s: 4 });
        return ons;
    }

    // ---------- textes ----------
    function normWord(w) {
        var s = String(w).toLowerCase();
        try { s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC"); return s.replace(new RegExp("[^\\p{L}\\p{N}]", "gu"), ""); } catch (e) {}
        return s.replace(/[^a-z0-9ㄱ-힣]/g, "");
    }

    function syllables(w) {
        var s = normWord(w), n = 0, i, c;
        if (!s) return 1;
        var asian = 0;
        for (i = 0; i < s.length; i++) { c = s.charCodeAt(i); if ((c >= 0xAC00 && c <= 0xD7A3) || (c >= 0x3040 && c <= 0x30FF) || (c >= 0x4E00 && c <= 0x9FFF)) asian++; }
        if (asian) return asian;
        var g = s.match(/[aeiouyàâäáãåéèêëíìîïóòôöõúùûüœæ]+/g);
        n = g ? g.length : 1;
        if (n > 1 && /[^aeiouy]e$/.test(s) && !/[^aeiouy]le$/.test(s)) n--;
        return Math.max(1, n);
    }

    function levenshtein(a, b) {
        if (a === b) return 0;
        var la = a.length, lb = b.length, i, j;
        if (!la) return lb;
        if (!lb) return la;
        var prev = [], cur = [];
        for (j = 0; j <= lb; j++) prev[j] = j;
        for (i = 1; i <= la; i++) {
            cur = [i];
            for (j = 1; j <= lb; j++) {
                var c = (a.charAt(i - 1) === b.charAt(j - 1)) ? 0 : 1;
                cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + c);
            }
            prev = cur;
        }
        return prev[lb];
    }

    function wordSim(a, b) {
        if (!a || !b) return 0;
        if (a === b) return 1;
        if (a.length <= 2 || b.length <= 2) return 0;
        return 1 - levenshtein(a, b) / Math.max(a.length, b.length);
    }

    // Toutes les passes (langues) réunies : un même mot entendu deux fois au même endroit = gardé une fois.
    function mergeWords(lists) {
        var all = [], i, j;
        for (i = 0; i < lists.length; i++) for (j = 0; j < lists[i].length; j++) all.push({ t: lists[i][j].t, w: lists[i][j].w, p: lists[i][j].p, n: normWord(lists[i][j].w), k: i });
        all.sort(function (a, b) { return a.t - b.t; });
        var out = [];
        for (i = 0; i < all.length; i++) {
            var cur = all[i], dup = -1;
            for (j = out.length - 1; j >= 0 && cur.t - out[j].t < 1; j--) if (out[j].k !== cur.k && (out[j].n === cur.n || wordSim(out[j].n, cur.n) >= 0.75)) { dup = j; break; }
            if (dup < 0) out.push(cur); else if (cur.p > out[dup].p) out[dup] = cur;
        }
        out.sort(function (a, b) { return a.t - b.t; });
        return out.map(function (x) { return { t: x.t, w: x.w, p: x.p }; });
    }

    // Choix global (programmation dynamique) : une option par mot, dans l'ordre, sans se marcher dessus.
    function bestPath(opts, minGap) {
        var n = opts.length, i, a, b, NEG = -1e18, sc = [], from = [];
        if (!n) return [];
        for (i = 0; i < n; i++) {
            sc.push([]); from.push([]);
            for (a = 0; a < opts[i].length; a++) {
                var o = opts[i][a], bv = (i === 0) ? 0 : NEG, bk = -1;
                if (i > 0) for (b = 0; b < opts[i - 1].length; b++) {
                    var pv = sc[i - 1][b];
                    if (pv <= NEG) continue;
                    var gap = o.t - opts[i - 1][b].t;
                    if (gap < 0.02) continue;
                    if (gap < minGap) { var q = (minGap - gap) / 0.03; pv -= q * q; }
                    if (pv > bv) { bv = pv; bk = b; }
                }
                sc[i].push(bv <= NEG ? NEG : bv + o.v);
                from[i].push(bk);
            }
        }
        var last = -1, lv = NEG, res = [];
        for (a = 0; a < sc[n - 1].length; a++) if (sc[n - 1][a] > lv) { lv = sc[n - 1][a]; last = a; }
        if (last < 0) return null;
        for (i = n - 1; i >= 0; i--) { res[i] = opts[i][last].t; last = from[i][last]; if (i > 0 && last < 0) return null; }
        return res;
    }

    function textAnchors(U, heard, t0, t1) {
        var n = U.length, i, j, Hd = [], anc = [], fix = [], score = 0;
        for (j = 0; j < heard.length; j++) if (heard[j].t >= t0 - 1 && heard[j].t <= t1 + 1) Hd.push({ n: normWord(heard[j].w), t: heard[j].t, f: !!heard[j].fix });
        var m = Hd.length;
        for (i = 0; i < n; i++) { anc.push(null); fix.push(false); }
        if (!m) return { anc: anc, fix: fix, score: 0 };
        var dp = [], bt = [];
        for (i = 0; i <= n; i++) { dp.push(new Float64Array(m + 1)); bt.push(new Uint8Array(m + 1)); }
        for (i = 1; i <= n; i++) {
            for (j = 1; j <= m; j++) {
                var best = dp[i - 1][j], dir = 1;
                if (dp[i][j - 1] > best) { best = dp[i][j - 1]; dir = 2; }
                var s = wordSim(U[i - 1], Hd[j - 1].n);
                if (s >= 0.6 && dp[i - 1][j - 1] + s > best) { best = dp[i - 1][j - 1] + s; dir = 3; }
                dp[i][j] = best; bt[i][j] = dir;
            }
        }
        score = dp[n][m];
        i = n; j = m;
        while (i > 0 && j > 0) {
            if (bt[i][j] === 3) { anc[i - 1] = Hd[j - 1].t; fix[i - 1] = Hd[j - 1].f; i--; j--; }
            else if (bt[i][j] === 1) i--;
            else j--;
        }
        return { anc: anc, fix: fix, score: score };
    }

    // ---------- paroles officielles synchronisées (LRC) ----------
    function lrcTime(m, s2, cs) { return parseInt(m, 10) * 60 + parseFloat(s2 + "." + (cs || "0")); }
    function parseLRC(text) {
        var lines = [], rows = String(text || "").split(/\r?\n/), i, m;
        for (i = 0; i < rows.length; i++) {
            var row = rows[i], times = [], re = /\[(\d+):(\d+)(?:[.:](\d+))?\]/g;
            while ((m = re.exec(row)) !== null) times.push(lrcTime(m[1], m[2], m[3]));
            if (!times.length) continue;
            var body = row.replace(/\[[^\]]*\]/g, "");
            var words = [], wr = /<(\d+):(\d+)(?:[.:](\d+))?>\s*([^<]*)/g, any = false;
            while ((m = wr.exec(body)) !== null) {
                any = true;
                var tw = lrcTime(m[1], m[2], m[3]);
                trim(m[4]).split(/\s+/).filter(Boolean).forEach(function (w, k) { words.push({ t: k ? null : tw, w: w }); });
            }
            var txt = trim(body.replace(/<[^>]*>/g, ""));
            if (!any) words = txt.split(/\s+/).filter(Boolean).map(function (w) { return { t: null, w: w }; });
            for (var k2 = 0; k2 < times.length; k2++) lines.push({ t: times[k2], text: txt, words: words });
        }
        lines.sort(function (a, b) { return a.t - b.t; });
        return lines;
    }

    // Empreinte d'un son mono (8 kHz) : énergie dans 16 bandes (espacées comme les notes), toutes les 10 ms,
    // comparée à sa moyenne de la dernière seconde (insensible au volume et à l'égalisation)
    var PB = 16, PLO = 100, PHI = 3800;
    function rhythmPrint(mono, sr) {
        var N = 512, hop = Math.round(sr / 100), fft = makeFFT(N), w = hann(N), re = new Float64Array(N), im = new Float64Array(N);
        var nf = Math.max(0, Math.floor((mono.length - N) / hop) + 1), out = [], b, f, i, k, edges = [];
        for (b = 0; b <= PB; b++) edges.push(PLO * Math.pow(PHI / PLO, b / PB));
        for (b = 0; b < PB; b++) out.push(new Float64Array(nf));
        for (f = 0; f < nf; f++) {
            for (i = 0; i < N; i++) { re[i] = mono[f * hop + i] * w[i]; im[i] = 0; }
            fft(re, im);
            for (b = 0; b < PB; b++) {
                var lo = Math.max(1, Math.floor(edges[b] * N / sr)), hi = Math.max(lo + 1, Math.min(N / 2, Math.ceil(edges[b + 1] * N / sr))), sum = 0;
                for (k = lo; k < hi; k++) sum += re[k] * re[k] + im[k] * im[k];
                out[b][f] = Math.log(1 + sum / (hi - lo) / 1e3);
            }
        }
        for (b = 0; b < PB; b++) {
            var a = out[b], c = new Float64Array(nf + 1), sd = 0;
            for (f = 0; f < nf; f++) c[f + 1] = c[f] + a[f];
            var tmp = new Float64Array(nf);
            for (f = 0; f < nf; f++) { var l = Math.max(0, f - 50), h = Math.min(nf, f + 51); tmp[f] = a[f] - (c[h] - c[l]) / (h - l); sd += tmp[f] * tmp[f]; }
            sd = Math.sqrt(sd / Math.max(1, nf)) || 1;
            for (f = 0; f < nf; f++) a[f] = tmp[f] / sd;
        }
        return out;
    }

    // Où se trouve l'extrait dans le morceau complet, et à quelle vitesse ?  orig = off + speed * tExtrait
    function findClip(clipP, fullP, onProgress) {
        var nb = clipP.length, Lc = clipP[0].length, Lf = fullP[0].length, b, i;
        if (Lc < 150 || Lf < Lc * 0.6) return null;
        var maxL = Math.ceil(Lc * 1.5) + 2, N = 1;
        while (N < Lf + maxL) N <<= 1;
        var fft = makeFFT(N), FR = [], FI = [];
        for (b = 0; b < nb; b++) {
            var r = new Float64Array(N), m = new Float64Array(N);
            r.set(fullP[b]); fft(r, m); FR.push(r); FI.push(m);
        }
        function tryS(sp) {
            var L = Math.floor((Lc - 1) * sp), accR = new Float64Array(N), accI = new Float64Array(N), nrm = 0, k;
            var sh = Math.round(Math.log(sp) / Math.log(Math.pow(PHI / PLO, 1 / PB))), nU = 0;
            for (b = 0; b < nb; b++) {
                var bb = b + sh;
                if (bb < 0 || bb >= nb) continue;
                nU++;
                var r = new Float64Array(N), m = new Float64Array(N), c = clipP[bb];
                for (i = 0; i < L; i++) { var x = i / sp, x0 = Math.floor(x), fr = x - x0; var v = c[x0] * (1 - fr) + (x0 + 1 < Lc ? c[x0 + 1] : 0) * fr; r[i] = v; nrm += v * v; }
                fft(r, m);
                // corrélation = conj(clip) x full
                for (k = 0; k < N; k++) { accR[k] += r[k] * FR[b][k] + m[k] * FI[b][k]; accI[k] += r[k] * FI[b][k] - m[k] * FR[b][k]; }
            }
            for (k = 0; k < N; k++) accI[k] = -accI[k];
            fft(accR, accI);
            var norm = Math.sqrt(nrm * L) * N + 1e-9, best = -1e9, bo = 0, o;
            var lim = Math.max(1, Lf - Math.floor(L * 0.6));
            for (o = 0; o < lim; o++) { var sc = accR[o] / norm; if (sc > best) { best = sc; bo = o; } }
            var sec = -1e9;
            for (o = 0; o < lim; o++) if (Math.abs(o - bo) > 150) { var s2 = accR[o] / norm; if (s2 > sec) sec = s2; }
            var y0 = bo > 0 ? accR[bo - 1] : accR[bo], y1 = accR[bo], y2 = bo + 1 < lim ? accR[bo + 1] : accR[bo], dd = y0 - 2 * y1 + y2;
            var frac = dd < 0 ? 0.5 * (y0 - y2) / dd : 0;
            return { s: sp, off: (bo + frac) / 100, score: best, ratio: best / Math.max(1e-6, sec) };
        }
        var bestR = null, sp;
        for (sp = 0.7; sp <= 1.5001; sp += 0.01) {
            var r1 = tryS(Math.round(sp * 1000) / 1000);
            if (!bestR || r1.score > bestR.score) bestR = r1;
            if (onProgress) onProgress((sp - 0.7) / 0.8);
        }
        var c0 = bestR.s;
        for (sp = c0 - 0.01; sp <= c0 + 0.0101; sp += 0.002) { var r2 = tryS(Math.round(sp * 1000) / 1000); if (r2.score > bestR.score) bestR = r2; }
        return bestR;
    }

    // Mots des paroles officielles qui tombent dans l'extrait, avec leur heure estimée (en temps du calque)
    function lrcWords(lines, map, t0, t1) {
        var out = [], i, k;
        for (i = 0; i < lines.length; i++) {
            var L = lines[i], st = map(L.t);
            var nx = (i + 1 < lines.length) ? map(lines[i + 1].t) : st + 6;
            if (nx < t0 - 0.2 || st > t1 - 0.05 || !L.words.length) continue;
            var syl = L.words.map(function (w) { return syllables(w.w); }), tot = 0;
            syl.forEach(function (x) { tot += x; });
            var span = Math.max(0.3, Math.min((nx - st) * 0.9, tot * 0.5));
            var acc = 0;
            for (k = 0; k < L.words.length; k++) {
                var tw = L.words[k].t !== null ? map(L.words[k].t) : st + span * acc / tot;
                out.push({ t: tw, w: L.words[k].w, fix: k === 0 || L.words[k].t !== null });
                acc += syl[k];
            }
        }
        return out;
    }

    // ---------- calage précis par modèle d'alignement (MMS) ----------
    var MMS_VOC = { "'": 28, a: 4, b: 20, c: 23, d: 16, e: 6, f: 27, g: 17, h: 18, i: 5, j: 25, k: 14, l: 15, m: 13, n: 7, o: 8, p: 21, q: 29, r: 12, s: 11, t: 10, u: 9, v: 24, w: 22, x: 30, y: 19, z: 26 };
    var HG_I = ["g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h"];
    var HG_V = ["a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu", "eu", "ui", "i"];
    var HG_F = ["", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "l", "l", "l", "p", "l", "m", "p", "p", "t", "t", "ng", "t", "t", "k", "t", "p", "t"];
    // mot -> lettres latines prononçables (le coréen est converti en sons : 뜨겁게 -> tteugeopge)
    function romanize(w) {
        var s = String(w).toLowerCase(), out = "", i;
        try { s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC"); } catch (e) {}
        for (i = 0; i < s.length; i++) {
            var c = s.charCodeAt(i);
            if (c >= 0xAC00 && c <= 0xD7A3) { var x = c - 0xAC00; out += HG_I[Math.floor(x / 588)] + HG_V[Math.floor((x % 588) / 28)] + HG_F[x % 28]; }
            else out += s.charAt(i);
        }
        out = out.replace(/œ/g, "oe").replace(/æ/g, "ae").replace(/ß/g, "ss").replace(/ç/g, "c");
        return out.replace(/[^a-z']/g, "");
    }

    // Alignement forcé CTC : logits [T x V] (une ligne toutes les 20 ms) + mots -> début/fin de chaque mot (en trames)
    function ctcAlign(logits, T, V, words) {
        var toks = [], wid = [], i, t, s;
        for (i = 0; i < words.length; i++) {
            var r = romanize(words[i]);
            for (var k = 0; k < r.length; k++) if (MMS_VOC[r.charAt(k)] !== undefined) { toks.push(MMS_VOC[r.charAt(k)]); wid.push(i); }
        }
        var res = [];
        for (i = 0; i < words.length; i++) res.push(null);
        if (!toks.length || T < 2) return res;
        var S = 2 * toks.length + 1, NEG = -1e30;
        if (toks.length > T) return res;
        var lp = new Float32Array(T * V);
        for (t = 0; t < T; t++) {
            var mx = -1e30, sum = 0, v;
            for (v = 0; v < V; v++) if (logits[t * V + v] > mx) mx = logits[t * V + v];
            for (v = 0; v < V; v++) sum += Math.exp(logits[t * V + v] - mx);
            var l = mx + Math.log(sum);
            for (v = 0; v < V; v++) lp[t * V + v] = logits[t * V + v] - l;
        }
        var ext = new Int32Array(S);
        for (s = 0; s < S; s++) ext[s] = (s % 2 === 0) ? 0 : toks[(s - 1) / 2];
        var prev = new Float64Array(S), cur = new Float64Array(S), bp = new Uint8Array(T * S);
        for (s = 0; s < S; s++) prev[s] = NEG;
        prev[0] = lp[ext[0]]; prev[1] = lp[ext[1]];
        for (t = 1; t < T; t++) {
            for (s = 0; s < S; s++) {
                var best = prev[s], b = 0;
                if (s > 0 && prev[s - 1] > best) { best = prev[s - 1]; b = 1; }
                if (s > 1 && ext[s] !== 0 && ext[s] !== ext[s - 2] && prev[s - 2] > best) { best = prev[s - 2]; b = 2; }
                cur[s] = best <= NEG ? NEG : best + lp[t * V + ext[s]];
                bp[t * S + s] = b;
            }
            var tmp = prev; prev = cur; cur = tmp;
        }
        s = prev[S - 1] >= prev[S - 2] ? S - 1 : S - 2;
        if (prev[s] <= NEG) return res;
        var path = new Int32Array(T);
        for (t = T - 1; t >= 0; t--) { path[t] = s; if (t > 0) s -= bp[t * S + s]; }
        for (t = 0; t < T; t++) {
            if (path[t] % 2 === 1) {
                var w = wid[(path[t] - 1) / 2];
                if (!res[w]) res[w] = { s: t, e: t + 1 }; else res[w].e = t + 1;
            }
        }
        return res;
    }

    // ---------- calage ----------
    // 1) tes paroles <-> mots entendus (ordre respecté) ; 2) mots non entendus placés selon leurs syllabes ;
    // 3) chaque mot posé sur une vraie attaque de la voix, tous ensemble (programmation dynamique).
    function alignWords(userWords, heard, ons, t0, t1) {
        var n = userWords.length, i, j;
        if (!n) return { words: [], matched: 0 };
        var U = [], syl = [];
        for (i = 0; i < n; i++) { U.push(normWord(userWords[i])); syl.push(syllables(userWords[i])); }
        // chaque passe (langue) est comparée à tes paroles ; la passe qui en reconnaît le plus sert de base,
        // les autres complètent les trous seulement si l'ordre reste logique
        var lists = (heard.length && heard[0] instanceof Array) ? heard : [heard];
        var best = null, bestSc = -1, res = [];
        for (var li0 = 0; li0 < lists.length; li0++) {
            var r0 = textAnchors(U, lists[li0], t0, t1);
            res.push(r0);
            if (r0.score > bestSc + 1e-9) { bestSc = r0.score; best = r0; }
        }
        var anc = best ? best.anc.slice() : [], fixA = best ? best.fix.slice() : [];
        for (i = 0; i < n; i++) if (anc[i] === undefined) anc[i] = null;
        for (var r1 = 0; r1 < res.length; r1++) {
            if (res[r1] === best) continue;
            for (i = 0; i < n; i++) {
                if (anc[i] !== null || res[r1].anc[i] === null) continue;
                var tt = res[r1].anc[i], okk = true;
                for (j = i - 1; j >= 0; j--) if (anc[j] !== null) { if (anc[j] >= tt - 0.05) okk = false; break; }
                for (j = i + 1; j < n; j++) if (anc[j] !== null) { if (anc[j] <= tt + 0.05) okk = false; break; }
                if (okk) anc[i] = tt;
            }
        }
        var matched = 0, idx = [];
        for (i = 0; i < n; i++) if (anc[i] !== null) { matched++; idx.push(i); }

        // rythme moyen (secondes par syllabe) d'après les mots reconnus
        var rates = [];
        for (i = 1; i < idx.length; i++) {
            var a = idx[i - 1], b = idx[i], sy = 0;
            for (j = a; j < b; j++) sy += syl[j];
            var dt = anc[b] - anc[a];
            if (dt > 0.05 && dt < 4) rates.push(dt / sy);
        }
        rates.sort(function (x, y) { return x - y; });
        var rate = rates.length ? rates[Math.floor(rates.length / 2)] : 0.3;
        rate = Math.max(0.16, Math.min(0.7, rate));

        var est = [];
        for (i = 0; i < n; i++) est.push(anc[i]);
        if (!matched) {
            var startT = t0, tot = 0;
            for (i = 0; i < ons.length; i++) if (ons[i].t >= t0 - 0.02 && ons[i].s >= 3) { startT = ons[i].t; break; }
            for (i = 0; i < n; i++) tot += syl[i];
            var span = Math.max(0.2, Math.min(t1 - 0.05, startT + tot * rate) - startT), acc0 = 0;
            for (i = 0; i < n; i++) { est[i] = startT + span * acc0 / tot; acc0 += syl[i]; }
        } else {
            var f0 = idx[0], l0 = idx[idx.length - 1], sb = 0, k;
            for (i = f0 - 1; i >= 0; i--) { sb += syl[i]; est[i] = anc[f0] - sb * rate; }
            if (f0 > 0 && est[0] < t0) { var sc = (anc[f0] - t0) / (anc[f0] - est[0]); for (i = 0; i < f0; i++) est[i] = anc[f0] - (anc[f0] - est[i]) * sc; }
            sb = 0;
            for (i = l0 + 1; i < n; i++) { sb += syl[i - 1]; est[i] = anc[l0] + sb * rate; }
            if (l0 < n - 1 && est[n - 1] > t1 - 0.05) { var sc2 = (t1 - 0.05 - anc[l0]) / (est[n - 1] - anc[l0]); for (i = l0 + 1; i < n; i++) est[i] = anc[l0] + (est[i] - anc[l0]) * Math.max(0, sc2); }
            for (k = 1; k < idx.length; k++) {
                var p0 = idx[k - 1], p1 = idx[k], tsy = 0, cum = 0;
                if (p1 - p0 < 2) continue;
                for (j = p0; j < p1; j++) tsy += syl[j];
                for (j = p0 + 1; j < p1; j++) { cum += syl[j - 1]; est[j] = anc[p0] + (anc[p1] - anc[p0]) * cum / tsy; }
            }
        }

        // pose sur les attaques : chaque mot choisit une attaque proche de son heure estimée (ou garde l'estimation)
        var opts = [];
        for (i = 0; i < n; i++) {
            var isA = anc[i] !== null, W = isA ? 0.35 : 0.55, sig = isA ? 0.2 : 0.33, li = [{ t: est[i], v: 0 }];
            if (fixA[i]) { W = 0.15; sig = 0.08; }
            for (j = 0; j < ons.length; j++) {
                var o = ons[j];
                if (o.t < est[i] - W || o.t > est[i] + W || o.t < t0 - 0.05 || o.t > t1) continue;
                var dd = (o.t - est[i]) / sig;
                li.push({ t: o.t, v: 1.2 * Math.log(1 + o.s) - dd * dd });
            }
            opts.push(li);
        }
        for (i = 1; i < n; i++) if (opts[i][0].t < opts[i - 1][0].t + 0.05) opts[i][0].t = opts[i - 1][0].t + 0.05;
        var times = bestPath(opts, 0.07);
        if (!times) { times = []; for (i = 0; i < n; i++) times.push(opts[i][0].t); }
        var out = [], prev = -1;
        for (i = 0; i < n; i++) {
            var t = times[i];
            if (t < t0) t = t0;
            if (t > t1 - 0.04) t = t1 - 0.04;
            if (t <= prev + 0.04) t = prev + 0.04;
            prev = t;
            out.push({ t: t, w: userWords[i], m: anc[i] !== null });
        }
        return { words: out, matched: matched };
    }

    G.LyricsCore = {
        trim: trim, promptFromLyrics: promptFromLyrics, readWhisperWords: readWhisperWords, mergeWords: mergeWords,
        isolateVoice: isolateVoice, wavBytes: wavBytes, voiceOnsets: voiceOnsets, alignWords: alignWords, syllables: syllables,
        parseLRC: parseLRC, rhythmPrint: rhythmPrint, findClip: findClip, lrcWords: lrcWords,
        romanize: romanize, ctcAlign: ctcAlign
    };
})(window);
