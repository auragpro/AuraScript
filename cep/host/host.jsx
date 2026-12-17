(function () {
    var SCRIPT_NAME = "AuraScript";
    var SETTINGS_SECTION = "AuraScript";
    var SETTINGS_KEY = "presets";
    var presets = [];

    function getActiveComp() {
        var item = app.project ? app.project.activeItem : null;
        return (item && item instanceof CompItem) ? item : null;
    }

    function trim(s) {
        return String(s).replace(/^\s+|\s+$/g, "");
    }

    function isWindows() {
        return $.os.indexOf("Windows") !== -1;
    }

    function getTextDocProp(layer) {
        return layer.property("ADBE Text Properties").property("ADBE Text Document");
    }

    function changeTextCase(comp, upper) {
        var sel = comp.selectedLayers, count = 0;
        function conv(td) {
            td.text = upper ? String(td.text).toUpperCase() : String(td.text).toLowerCase();
            return td;
        }
        for (var i = 0; i < sel.length; i++) {
            if (!(sel[i] instanceof TextLayer)) continue;
            var prop = getTextDocProp(sel[i]);
            if (prop.numKeys > 0) {
                for (var k = 1; k <= prop.numKeys; k++) prop.setValueAtKey(k, conv(prop.keyValue(k)));
            } else {
                prop.setValue(conv(prop.value));
            }
            count++;
        }
        return count;
    }

    function deselectAll(comp) {
        for (var i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
    }

    function loadPresets() {
        presets = [];
        var arr = null;
        try {
            if (app.settings.haveSetting(SETTINGS_SECTION, SETTINGS_KEY)) {
                arr = eval(app.settings.getSetting(SETTINGS_SECTION, SETTINGS_KEY));
            }
        } catch (e) {
            arr = null;
        }
        if (!(arr instanceof Array)) return;
        for (var i = 0; i < arr.length; i++) {
            var p = arr[i];
            if (p && p.path && /\.ffx$/i.test(p.path)) {
                presets.push({ name: p.name || decodeURI(new File(p.path).name), path: p.path });
            }
        }
    }

    function savePresets() {
        app.settings.saveSetting(SETTINGS_SECTION, SETTINGS_KEY, presets.toSource());
    }

    function propPath(prop) {
        var parts = [];
        var p = prop;
        while (p && p.parentProperty) {
            parts.unshift(p.propertyIndex);
            p = p.parentProperty;
        }
        return parts.join("/");
    }

    function walkProps(group, cb) {
        for (var i = 1; i <= group.numProperties; i++) {
            var p = null;
            try { p = group.property(i); } catch (e) { p = null; }
            if (!p || p.matchName === "ADBE Marker") continue;
            try {
                if (p.propertyType === PropertyType.PROPERTY) {
                    if (p.propertyValueType !== PropertyValueType.NO_VALUE && p.canVaryOverTime) cb(p);
                } else {
                    walkProps(p, cb);
                }
            } catch (e) {}
        }
    }

    function snapshotKeys(layer) {
        var set = {};
        walkProps(layer, function (p) {
            var path = propPath(p);
            for (var k = 1; k <= p.numKeys; k++) set[path + "|" + p.keyTime(k).toFixed(4)] = true;
        });
        return set;
    }

    function readKey(p, k) {
        var d = {
            time: p.keyTime(k),
            value: p.keyValue(k),
            inInterp: p.keyInInterpolationType(k),
            outInterp: p.keyOutInterpolationType(k)
        };
        try { d.inEase = p.keyInTemporalEase(k); d.outEase = p.keyOutTemporalEase(k); } catch (e) {}
        try { d.tContinuous = p.keyTemporalContinuous(k); d.tAuto = p.keyTemporalAutoBezier(k); } catch (e) {}
        if (p.isSpatial) {
            try {
                d.inTan = p.keyInSpatialTangent(k);
                d.outTan = p.keyOutSpatialTangent(k);
                d.sContinuous = p.keySpatialContinuous(k);
                d.sAuto = p.keySpatialAutoBezier(k);
            } catch (e) {}
        }
        return d;
    }

    function scaleEase(arr, factor) {
        var out = [];
        for (var i = 0; i < arr.length; i++) {
            var sp = factor > 0 ? arr[i].speed / factor : arr[i].speed;
            out.push(new KeyframeEase(sp, arr[i].influence));
        }
        return out;
    }

    function writeKey(p, d, newTime, factor) {
        var idx = p.addKey(newTime);
        p.setValueAtKey(idx, d.value);
        try { p.setInterpolationTypeAtKey(idx, d.inInterp, d.outInterp); } catch (e) {}
        try {
            if (d.tContinuous !== undefined) p.setTemporalContinuousAtKey(idx, d.tContinuous);
            if (d.tAuto !== undefined) p.setTemporalAutoBezierAtKey(idx, d.tAuto);
        } catch (e) {}
        try {
            if (d.inEase && d.outEase && !d.tAuto) {
                p.setTemporalEaseAtKey(idx, scaleEase(d.inEase, factor), scaleEase(d.outEase, factor));
            }
        } catch (e) {}
        if (p.isSpatial && d.inTan) {
            try {
                p.setSpatialTangentsAtKey(idx, d.inTan, d.outTan);
                p.setSpatialContinuousAtKey(idx, d.sContinuous);
                p.setSpatialAutoBezierAtKey(idx, d.sAuto);
            } catch (e) {}
        }
    }

    function stretchNewKeys(layer, before) {
        var targets = [];
        var minT = null, maxT = null;

        walkProps(layer, function (p) {
            if (p.numKeys === 0) return;
            var path = propPath(p);
            var idxs = [];
            for (var k = 1; k <= p.numKeys; k++) {
                if (!before[path + "|" + p.keyTime(k).toFixed(4)]) {
                    idxs.push(k);
                    var t = p.keyTime(k);
                    if (minT === null || t < minT) minT = t;
                    if (maxT === null || t > maxT) maxT = t;
                }
            }
            if (idxs.length) targets.push({ prop: p, keys: idxs });
        });

        if (!targets.length || maxT - minT <= 0.0001) return 0;

        var start = layer.inPoint, end = layer.outPoint;
        var factor = (end - start) / (maxT - minT);

        for (var i = 0; i < targets.length; i++) {
            var p = targets[i].prop;
            var data = [];
            var j;
            for (j = 0; j < targets[i].keys.length; j++) data.push(readKey(p, targets[i].keys[j]));
            for (j = targets[i].keys.length - 1; j >= 0; j--) p.removeKey(targets[i].keys[j]);
            for (j = 0; j < data.length; j++) {
                writeKey(p, data[j], start + (data[j].time - minT) * factor, factor);
            }
        }
        return targets.length;
    }

    function applyPresetToLayer(comp, preset, layer) {
        var f = new File(preset.path);
        if (!f.exists) throw new Error("Fichier de preset introuvable :\n" + preset.path);

        var before = snapshotKeys(layer);
        deselectAll(comp);
        layer.selected = true;
        comp.time = layer.inPoint;
        layer.applyPreset(f);
        stretchNewKeys(layer, before);
    }

    function applyPresetToLayers(comp, preset, layers) {
        var savedTime = comp.time;
        for (var i = 0; i < layers.length; i++) applyPresetToLayer(comp, preset, layers[i]);
        comp.time = savedTime;
        deselectAll(comp);
        for (var j = 0; j < layers.length; j++) layers[j].selected = true;
    }

    function newLayerByCommand(comp, names, fallbackId, isWanted) {
        var ids = [];
        for (var i = 0; i < names.length; i++) {
            try {
                var id = app.findMenuCommandId(names[i]);
                if (id) ids.push(id);
            } catch (e) {}
        }
        ids.push(fallbackId);
        for (var j = 0; j < ids.length; j++) {
            var before = comp.numLayers;
            try { app.executeCommand(ids[j]); } catch (e2) { continue; }
            if (comp.numLayers > before) {
                var sel = comp.selectedLayers;
                var lay = sel.length ? sel[0] : comp.layer(1);
                if (isWanted(lay)) return lay;
                try { lay.remove(); } catch (e3) {}
            }
        }
        return null;
    }

    function isAdjustment(l) { return l.adjustmentLayer === true; }
    function isNull(l) { return l.nullLayer === true; }

    function nextDefaultName(comp, base) {
        var max = 0;
        var re = new RegExp("^" + base + " (\\d+)$");
        for (var i = 1; i <= comp.numLayers; i++) {
            var m = String(comp.layer(i).name).match(re);
            if (m && parseInt(m[1], 10) > max) max = parseInt(m[1], 10);
        }
        return base + " " + (max + 1);
    }

    function createSpanLayerFor(comp, srcLayer, kind) {
        var inP = srcLayer.inPoint;
        var outP = srcLayer.outPoint;
        if (outP - inP <= 0) throw new Error("Le calque \u00ab " + srcLayer.name + " \u00bb a une dur\u00e9e nulle.");

        deselectAll(comp);
        srcLayer.selected = true;
        var lay = null;

        if (kind === "adjust") {
            lay = newLayerByCommand(comp, ["Adjustment Layer", "Calque d'effets", "Calque d\u2019effets"], 2279, isAdjustment);
            if (!lay) {
                lay = comp.layers.addSolid([1, 1, 1], nextDefaultName(comp, "Adjustment Layer"),
                    comp.width, comp.height, comp.pixelAspect, comp.duration);
                lay.adjustmentLayer = true;
            }
        } else if (kind === "null") {
            lay = newLayerByCommand(comp, ["Null Object", "Objet nul"], 2767, isNull);
            if (!lay) lay = comp.layers.addNull(comp.duration);
        } else {
            lay = comp.layers.addText("Texte");
            var prop = getTextDocProp(lay);
            var td = prop.value;
            td.justification = ParagraphJustification.CENTER_JUSTIFY;
            prop.setValue(td);
            centerTextLayer(lay, comp);
        }

        lay.inPoint = inP;
        lay.outPoint = outP;
        lay.moveBefore(srcLayer);
        return lay;
    }

    var ALIGN_LABELS = [
        ["Haut gauche", "Haut centre", "Haut droite"],
        ["Milieu gauche", "Centre", "Milieu droite"],
        ["Bas gauche", "Bas centre", "Bas droite"]
    ];

    function getPosProps(layer) {
        var tr = layer.property("ADBE Transform Group");
        var pos = tr.property("ADBE Position");
        if (pos.dimensionsSeparated) {
            return { sep: true, x: tr.property("ADBE Position_0"), y: tr.property("ADBE Position_1") };
        }
        return { sep: false, p: pos };
    }

    function layerRect(layer, t) {
        var r;
        if (layer instanceof TextLayer || layer instanceof ShapeLayer) {
            r = layer.sourceRectAtTime(t, false);
        } else if (layer.source && layer.source.width) {
            r = { left: 0, top: 0, width: layer.source.width, height: layer.source.height };
        } else {
            r = null;
        }
        var tr = layer.property("ADBE Transform Group");
        var a = r ? tr.property("ADBE Anchor Point").valueAtTime(t, false) : [0, 0];
        var s = r ? tr.property("ADBE Scale").valueAtTime(t, false) : [100, 100];
        if (!r) r = { left: 0, top: 0, width: 0, height: 0 };
        var pp = getPosProps(layer);
        var px, py;
        if (pp.sep) {
            px = pp.x.valueAtTime(t, false);
            py = pp.y.valueAtTime(t, false);
        } else {
            var v = pp.p.valueAtTime(t, false);
            px = v[0];
            py = v[1];
        }
        var sx = s[0] / 100, sy = s[1] / 100;
        var x1 = px + (r.left - a[0]) * sx, x2 = px + (r.left + r.width - a[0]) * sx;
        var y1 = py + (r.top - a[1]) * sy, y2 = py + (r.top + r.height - a[1]) * sy;
        return {
            left: Math.min(x1, x2), top: Math.min(y1, y2),
            width: Math.abs(x2 - x1), height: Math.abs(y2 - y1)
        };
    }

    function shiftProp(prop, delta) {
        var k, v;
        if (prop.numKeys > 0) {
            for (k = 1; k <= prop.numKeys; k++) {
                v = prop.keyValue(k);
                prop.setValueAtKey(k, (v instanceof Array) ? addVec(v, delta) : v + delta[0]);
            }
        } else {
            v = prop.value;
            prop.setValue((v instanceof Array) ? addVec(v, delta) : v + delta[0]);
        }
    }

    function addVec(v, d) {
        var out = [];
        for (var i = 0; i < v.length; i++) out.push(v[i] + (i < d.length ? d[i] : 0));
        return out;
    }

    function moveLayerBy(layer, dx, dy) {
        var pp = getPosProps(layer);
        if (pp.sep) {
            shiftProp(pp.x, [dx]);
            shiftProp(pp.y, [dy]);
        } else {
            shiftProp(pp.p, [dx, dy]);
        }
    }

    function shiftPosBy(p, dx, dy, dimIndex) {
        function add(v) {
            if (dimIndex === 0) return v + dx;
            if (dimIndex === 1) return v + dy;
            var o = [v[0] + dx, v[1] + dy];
            if (v.length > 2) o.push(v[2]);
            return o;
        }
        if (p.numKeys > 0) {
            for (var k = 1; k <= p.numKeys; k++) p.setValueAtKey(k, add(p.keyValue(k)));
        } else {
            p.setValue(add(p.value));
        }
    }

    function centerAnchors(comp) {
        var sel = comp.selectedLayers, done = 0, skipped = 0;
        for (var i = 0; i < sel.length; i++) {
            var L = sel[i];
            if (L instanceof CameraLayer || L instanceof LightLayer) { skipped++; continue; }
            var tr = L.property("ADBE Transform Group");
            var ap = tr.property("ADBE Anchor Point");
            if (!ap || ap.numKeys > 0 || ap.expressionEnabled) { skipped++; continue; }
            var t = comp.time;
            var r;
            try { r = L.sourceRectAtTime(t, false); } catch (e) { r = null; }
            if (!r || (r.width === 0 && r.height === 0)) {
                try { r = { left: 0, top: 0, width: L.width, height: L.height }; } catch (e2) { skipped++; continue; }
            }
            var old = ap.value;
            var nx = r.left + r.width / 2, ny = r.top + r.height / 2;
            var dax = nx - old[0], day = ny - old[1];
            if (Math.abs(dax) < 0.001 && Math.abs(day) < 0.001) { done++; continue; }

            var sc = tr.property("ADBE Scale").valueAtTime(t, false);
            var rotProp = tr.property("ADBE Rotate Z");
            var rot = rotProp ? rotProp.valueAtTime(t, false) : 0;
            var a = rot * Math.PI / 180;
            var sx = dax * sc[0] / 100, sy = day * sc[1] / 100;
            var px = sx * Math.cos(a) - sy * Math.sin(a);
            var py = sx * Math.sin(a) + sy * Math.cos(a);

            var nv = [nx, ny];
            if (old.length > 2) nv.push(old[2]);
            ap.setValue(nv);

            var pos = tr.property("ADBE Position");
            if (pos.dimensionsSeparated) {
                shiftPosBy(tr.property("ADBE Position_0"), px, py, 0);
                shiftPosBy(tr.property("ADBE Position_1"), px, py, 1);
            } else {
                shiftPosBy(pos, px, py, -1);
            }
            done++;
        }
        return { done: done, skipped: skipped };
    }

    function uniqueCompName(base) {
        var name = base, n = 1;
        for (;;) {
            var used = false;
            for (var i = 1; i <= app.project.numItems; i++) {
                if (app.project.item(i).name === name) { used = true; break; }
            }
            if (!used) return name;
            n++;
            name = base + " " + n;
        }
    }

    function precomposeSelected(comp) {
        var sel = comp.selectedLayers;
        if (!sel.length) return null;
        var idx = [], minIn = null, maxOut = null;
        for (var i = 0; i < sel.length; i++) {
            idx.push(sel[i].index);
            if (minIn === null || sel[i].inPoint < minIn) minIn = sel[i].inPoint;
            if (maxOut === null || sel[i].outPoint > maxOut) maxOut = sel[i].outPoint;
        }
        idx.sort(function (a, b) { return a - b; });
        var base = "Precomp";
        if (sel.length === 1) base = sel[0].name + " precomp";
        var newComp = comp.layers.precompose(idx, uniqueCompName(base), true);
        var layer = comp.layer(idx[0]);
        try {
            if (layer.source === newComp) {
                layer.inPoint = minIn;
                layer.outPoint = maxOut;
            }
        } catch (e) {}
        return newComp;
    }

    function hasLayerExtras(layer) {
        try {
            var fx = layer.property("ADBE Effect Parade");
            if (fx && fx.numProperties > 0) return true;
            if (layer.timeRemapEnabled) return true;
            var tr = layer.property("ADBE Transform Group");
            for (var i = 1; i <= tr.numProperties; i++) {
                if (tr.property(i).numKeys > 0) return true;
            }
        } catch (e) {}
        return false;
    }

    function setLayerSpan(l, tIn, tOut) {
        try { l.outPoint = tOut; } catch (e) {}
        try { l.inPoint = tIn; } catch (e2) {}
        try { l.outPoint = tOut; } catch (e3) {}
    }

    function layerIdSet(comp) {
        var set = {};
        for (var i = 1; i <= comp.numLayers; i++) set[comp.layer(i).id] = true;
        return set;
    }

    function findAddedLayer(comp, before) {
        for (var i = 1; i <= comp.numLayers; i++) {
            if (!before[comp.layer(i).id]) return comp.layer(i);
        }
        return null;
    }

    function uncompose(comp, layer) {
        var src = layer.source;
        var off = layer.startTime;
        var k = 1;
        try { k = layer.stretch / 100; } catch (eS) {}
        var map = {};
        var created = [];
        for (var i = 1; i <= src.numLayers; i++) {
            var L = src.layer(i);
            var before = layerIdSet(comp);
            L.copyToComp(comp);
            var nl = findAddedLayer(comp, before);
            if (!nl) throw new Error("impossible de retrouver le calque copi\u00e9 \u00ab " + L.name + " \u00bb");
            try { if (k !== 1) nl.stretch = L.stretch * k; } catch (eS2) {}
            nl.startTime = off + L.startTime * k;
            var a = off + L.inPoint * k, b = off + L.outPoint * k;
            if (k < 0) { var tmp = a; a = b; b = tmp; }
            setLayerSpan(nl, a, b);
            nl.moveBefore(layer);
            map[L.index] = nl;
            created.push({ src: L, dst: nl });
        }
        for (var j = 0; j < created.length; j++) {
            try {
                var par = created[j].src.parent;
                if (par && map[par.index]) created[j].dst.setParentWithJump(map[par.index]);
            } catch (e) {}
        }
        layer.remove();
        return created.length;
    }

    function alignLayers(comp, h, v) {
        h = Number(h);
        v = Number(v);
        var sel = comp.selectedLayers;
        var t = comp.time;
        var moved = 0, skipped = 0;
        for (var i = 0; i < sel.length; i++) {
            var layer = sel[i];
            var wasLocked = layer.locked;
            var parent = layer.parent;
            try {
                if (wasLocked) layer.locked = false;
                if (parent) layer.setParentWithJump();
                var r = layerRect(layer, t);
                var tx = comp.width - r.width;
                if (h === 0) tx = 0;
                else if (h === 1) tx = (comp.width - r.width) / 2;
                var ty = comp.height - r.height;
                if (v === 0) ty = 0;
                else if (v === 1) ty = (comp.height - r.height) / 2;
                moveLayerBy(layer, tx - r.left, ty - r.top);
                moved++;
            } catch (e) {
                skipped++;
            }
            try { if (parent && !layer.parent) layer.setParentWithJump(parent); } catch (e2) {}
            try { if (wasLocked) layer.locked = true; } catch (e3) {}
        }
        return { moved: moved, skipped: skipped };
    }

    function getMarkers(comp) {
        var sel = comp.selectedLayers;
        var i, k, m, times = [];
        for (i = 0; i < sel.length; i++) {
            m = sel[i].property("ADBE Marker");
            if (m && m.numKeys > 0) {
                for (k = 1; k <= m.numKeys; k++) times.push(m.keyTime(k));
                return { times: times, end: sel[i].outPoint, source: "le calque \u00ab " + sel[i].name + " \u00bb" };
            }
        }
        m = comp.markerProperty;
        if (m && m.numKeys > 0) {
            for (k = 1; k <= m.numKeys; k++) times.push(m.keyTime(k));
            return { times: times, end: comp.duration, source: "la composition" };
        }
        return null;
    }

    function centerTextLayer(layer, comp) {
        var r = layer.sourceRectAtTime(layer.inPoint, false);
        var tr = layer.property("ADBE Transform Group");
        tr.property("ADBE Anchor Point").setValue([r.left + r.width / 2, r.top + r.height / 2]);
        tr.property("ADBE Position").setValue([comp.width / 2, comp.height / 2]);
    }

    function placeWordMarkers(layer, words, replace) {
        var mk = layer.property("ADBE Marker");
        if (replace) { while (mk.numKeys > 0) mk.removeKey(1); }
        var k = 1;
        try { k = layer.stretch / 100; } catch (e) {}
        var times = [], values = [];
        var last = -1;
        for (var i = 0; i < words.length; i++) {
            var t = layer.startTime + words[i].t * k;
            if (t < layer.inPoint - 0.05 || t >= layer.outPoint) continue;
            if (t <= last + 0.001) t = last + 0.01;
            last = t;
            times.push(t);
            values.push(new MarkerValue(words[i].w));
        }
        if (times.length) {
            try { mk.setValuesAtTimes(times, values); }
            catch (e2) { for (var j = 0; j < times.length; j++) mk.setValueAtTime(times[j], values[j]); }
        }
        return times.length;
    }

    function createLyrics(comp, rawText, fontSize, preset) {
        var rawWords = String(rawText).split(/\s+/);
        var lines = [];
        for (var i = 0; i < rawWords.length; i++) {
            var l = trim(rawWords[i]);
            if (l !== "") lines.push(l);
        }
        if (!lines.length) throw new Error("\u00c9cris d'abord les paroles (un mot = un texte).");

        var mk = getMarkers(comp);
        if (!mk) {
            throw new Error("Aucun marqueur trouv\u00e9.\n\nAjoute des marqueurs sur la composition " +
                "(touche * du pav\u00e9 num\u00e9rique, aucun calque s\u00e9lectionn\u00e9) ou sur ton calque audio " +
                "(s\u00e9lectionne-le puis touche *), un marqueur au d\u00e9but de chaque mot.");
        }

        var n = Math.min(lines.length, mk.times.length);
        var created = [];

        for (var j = 0; j < n; j++) {
            var start = mk.times[j];
            var end = (j + 1 < mk.times.length) ? mk.times[j + 1] : mk.end;
            if (end <= start) end = start + 2;

            var t = comp.layers.addText(lines[j]);
            var prop = getTextDocProp(t);
            var td = prop.value;
            td.fontSize = fontSize;
            td.applyFill = true;
            td.fillColor = [1, 1, 1];
            td.justification = ParagraphJustification.CENTER_JUSTIFY;
            prop.setValue(td);

            t.inPoint = start;
            t.outPoint = end;
            t.label = 9;
            centerTextLayer(t, comp);
            created.push(t);
        }

        if (preset && created.length) applyPresetToLayers(comp, preset, created);

        var msg = created.length + " texte(s) cr\u00e9\u00e9(s) depuis les marqueurs de " + mk.source + ".";
        if (lines.length > mk.times.length) {
            msg += "\n" + (lines.length - mk.times.length) + " mot(s) sans marqueur ignor\u00e9(s).";
        }
        return msg;
    }

    var CURVE_FILE = new File(Folder.userData.fsName + "/AuraScript/curves.json");
    var MY_LIB = "Mes courbes";
    var curveLib = [];

    function clampNum(v, a, b) {
        if (v < a) return a;
        if (v > b) return b;
        return v;
    }

    function round4(v) { return Math.round(v * 10000) / 10000; }

    function newCurveId() {
        return "c" + new Date().getTime() + "_" + Math.floor(Math.random() * 1000000);
    }

    function isNum(v) { return typeof v === "number" && !isNaN(v) && isFinite(v); }

    function isNum4(a) {
        if (!(a instanceof Array) || a.length !== 4) return false;
        for (var i = 0; i < 4; i++) if (!isNum(Number(a[i])) || a[i] === null || a[i] === "") return false;
        return true;
    }

    function mirrorBez(b) {
        return [1 - b[2], 1 - b[3], 1 - b[0], 1 - b[1]];
    }

    function cloneCurve(c) {
        var segs = [];
        for (var i = 0; i < c.segs.length; i++) segs.push([c.segs[i][0], c.segs[i][1], c.segs[i][2], c.segs[i][3]]);
        return {
            id: c.id, name: c.name, lib: c.lib, keys: c.keys, segs: segs,
            mid: c.mid ? [c.mid[0], c.mid[1]] : [0.5, 1],
            end: (c.end === undefined) ? 0 : c.end
        };
    }

    function defaultCurve() {
        return { id: null, name: "", lib: MY_LIB, keys: 2, segs: [[0.33, 0, 0.2, 1]], mid: [0.5, 1], end: 0 };
    }

    function sanitizeCurve(c) {
        var out = defaultCurve();
        out.id = c.id ? String(c.id) : newCurveId();
        out.name = c.name ? String(c.name) : "Courbe";
        out.lib = c.lib ? String(c.lib) : MY_LIB;
        out.keys = (Number(c.keys) === 3) ? 3 : 2;
        out.segs = [];
        var n = out.keys - 1;
        for (var i = 0; i < n; i++) {
            var s = (c.segs && isNum4(c.segs[i])) ? c.segs[i] : [0.33, 0, 0.2, 1];
            out.segs.push([clampNum(Number(s[0]), 0, 1), clampNum(Number(s[1]), -3, 4),
                clampNum(Number(s[2]), 0, 1), clampNum(Number(s[3]), -3, 4)]);
        }
        if (c.mid instanceof Array && c.mid.length === 2) {
            out.mid = [clampNum(Number(c.mid[0]), 0.05, 0.95), clampNum(Number(c.mid[1]), -1, 2)];
        }
        if (isNum(Number(c.end))) out.end = clampNum(Number(c.end), -1, 2);
        if (out.keys === 3) fixThreeKeyValues(out);
        return out;
    }

    function fixThreeKeyValues(c) {
        if (Math.abs(c.mid[1]) < 0.05) c.mid[1] = (c.mid[1] < 0) ? -0.05 : 0.05;
        if (Math.abs(c.end - c.mid[1]) < 0.05) c.end = (c.end < c.mid[1]) ? c.mid[1] - 0.05 : c.mid[1] + 0.05;
    }

    function toJSON(v, ind) {
        ind = ind || "";
        var i, out, k;
        if (v === null || v === undefined) return "null";
        if (typeof v === "number") return isFinite(v) ? String(round4(v)) : "0";
        if (typeof v === "boolean") return v ? "true" : "false";
        if (typeof v === "string") {
            return "\"" + v.replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t") + "\"";
        }
        if (v instanceof Array) {
            out = [];
            for (i = 0; i < v.length; i++) out.push(toJSON(v[i], ind));
            return "[" + out.join(", ") + "]";
        }
        out = [];
        for (k in v) {
            if (v.hasOwnProperty(k)) out.push(ind + "  " + toJSON(String(k)) + ": " + toJSON(v[k], ind + "  "));
        }
        return "{\n" + out.join(",\n") + "\n" + ind + "}";
    }

    function parseJSONSafe(text) {
        text = String(text);
        if (text.charCodeAt(0) === 0xFEFF) text = text.substring(1);
        var t = text.replace(/\\(?:["\\\/bfnrt]|u[0-9a-fA-F]{4})/g, "@")
            .replace(/"[^"\\\n\r]*"|true|false|null|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?/g, "]")
            .replace(/(?:^|:|,)(?:\s*\[)+/g, "");
        if (/^[\],:{}\s]*$/.test(t)) return eval("(" + text + ")");
        throw new Error("Ce fichier n'est pas un JSON valide.");
    }

    function readTextFile(f) {
        f.encoding = "UTF-8";
        if (!f.open("r")) return "";
        var s = f.read();
        f.close();
        if (s.charCodeAt(0) === 0xFEFF) s = s.substring(1);
        return s;
    }

    function starterCurves() {
        return [
            sanitizeCurve({ name: "Snap", lib: MY_LIB, keys: 2, segs: [[0.9, 0, 0.1, 1]] }),
            sanitizeCurve({ name: "Ease out fort", lib: MY_LIB, keys: 2, segs: [[0.16, 1, 0.3, 1]] }),
            sanitizeCurve({ name: "Ease in-out", lib: MY_LIB, keys: 2, segs: [[0.65, 0, 0.35, 1]] }),
            sanitizeCurve({ name: "Zoom aller-retour", lib: MY_LIB, keys: 3,
                segs: [[0.2, 0.8, 0.3, 1], [0.7, 0, 0.8, 0.2]], mid: [0.5, 1], end: 0 })
        ];
    }

    function loadCurveLib() {
        curveLib = [];
        try {
            if (CURVE_FILE.exists) {
                var data = parseJSONSafe(readTextFile(CURVE_FILE));
                var arr = (data && data.curves instanceof Array) ? data.curves : data;
                if (arr instanceof Array) {
                    for (var i = 0; i < arr.length; i++) {
                        if (arr[i]) curveLib.push(sanitizeCurve(arr[i]));
                    }
                }
                return;
            }
        } catch (e) {}
        curveLib = starterCurves();
        saveCurveLib();
    }

    function saveCurveLib() {
        try {
            if (!CURVE_FILE.parent.exists) CURVE_FILE.parent.create();
            CURVE_FILE.encoding = "UTF-8";
            if (!CURVE_FILE.open("w")) return false;
            CURVE_FILE.write(toJSON({ version: 1, curves: curveLib }));
            CURVE_FILE.close();
            return true;
        } catch (e) {
            return false;
        }
    }

    function libraryNames() {
        var names = [MY_LIB];
        for (var i = 0; i < curveLib.length; i++) {
            var found = false;
            for (var j = 0; j < names.length; j++) if (names[j] === curveLib[i].lib) { found = true; break; }
            if (!found) names.push(curveLib[i].lib);
        }
        return names;
    }

    function findCurveIndex(id) {
        for (var i = 0; i < curveLib.length; i++) if (curveLib[i].id === id) return i;
        return -1;
    }

    function bezFromString(s) {
        var m = String(s).match(/(-?[\d.]+(?:e-?\d+)?)\s*,\s*(-?[\d.]+(?:e-?\d+)?)\s*,\s*(-?[\d.]+(?:e-?\d+)?)\s*,\s*(-?[\d.]+(?:e-?\d+)?)/i);
        if (!m) return null;
        return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
    }

    function extractCurves(node, out, nameHint, depth) {
        if (depth > 8 || node === null || node === undefined) return;
        var i, k, v;
        if (node instanceof Array) {
            if (isNum4(node)) { out.push({ name: nameHint, v: node }); return; }
            for (i = 0; i < node.length; i++) extractCurves(node[i], out, null, depth + 1);
            return;
        }
        if (typeof node === "string") {
            if (/cubic-bezier/i.test(node)) {
                v = bezFromString(node);
                if (v) out.push({ name: nameHint, v: v });
            }
            return;
        }
        if (typeof node !== "object") return;

        var nm = node.name || node.title || node.label || nameHint;
        var cand = [node.value, node.curve, node.bezier, node.cubicBezier, node.cubic_bezier, node.points, node.values, node.ease, node.easing];
        for (i = 0; i < cand.length; i++) {
            v = cand[i];
            if (v === undefined || v === null) continue;
            if (typeof v === "string") v = bezFromString(v);
            if (v && isNum4(v)) { out.push({ name: nm, v: v }); return; }
        }
        if (isNum(Number(node.x1)) && isNum(Number(node.y1)) && isNum(Number(node.x2)) && isNum(Number(node.y2))) {
            out.push({ name: nm, v: [node.x1, node.y1, node.x2, node.y2] });
            return;
        }
        for (k in node) {
            if (!node.hasOwnProperty(k)) continue;
            var hint = null;
            if (isNum4(node[k])) hint = k;
            extractCurves(node[k], out, hint, depth + 1);
        }
    }

    function curvesFromText(text) {
        var out = [];
        try {
            extractCurves(parseJSONSafe(text), out, null, 0);
        } catch (e) {
            out = [];
        }
        if (out.length) return out;
        var re = /(?:cubic-bezier\s*\(|\[)\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*[\)\]]/gi;
        var m;
        while ((m = re.exec(text)) !== null) out.push({ name: null, v: [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])] });
        return out;
    }

    function fileBaseName(f) {
        return decodeURI(f.name).replace(/\.[^.]+$/, "");
    }

    function importCurvesInto(found, libName) {
        var added = 0;
        for (var i = 0; i < found.length; i++) {
            var v = found[i].v;
            var bez = [clampNum(Number(v[0]), 0, 1), clampNum(Number(v[1]), -3, 4), clampNum(Number(v[2]), 0, 1), clampNum(Number(v[3]), -3, 4)];
            var name = found[i].name ? String(found[i].name) : ("Courbe " + (i + 1));
            var dup = false;
            for (var j = 0; j < curveLib.length; j++) {
                var c = curveLib[j];
                if (c.lib === libName && c.name === name && c.keys === 2 &&
                    Math.abs(c.segs[0][0] - bez[0]) < 0.0005 && Math.abs(c.segs[0][1] - bez[1]) < 0.0005 &&
                    Math.abs(c.segs[0][2] - bez[2]) < 0.0005 && Math.abs(c.segs[0][3] - bez[3]) < 0.0005) { dup = true; break; }
            }
            if (dup) continue;
            curveLib.push(sanitizeCurve({ name: name, lib: libName, keys: 2, segs: [bez] }));
            added++;
        }
        return added;
    }

    function importFlowFile(f) {
        var found = curvesFromText(readTextFile(f));
        return { found: found.length, added: importCurvesInto(found, "Flow \u00b7 " + fileBaseName(f)) };
    }

    function collectFlowFiles(folder, depth, list) {
        if (!folder.exists || depth > 3) return;
        var items = folder.getFiles();
        for (var i = 0; i < items.length; i++) {
            if (items[i] instanceof Folder) collectFlowFiles(items[i], depth + 1, list);
            else if (/\.(flow|json|txt)$/i.test(items[i].name)) list.push(items[i]);
        }
    }

    function importFlowFolder(folder) {
        var files = [];
        collectFlowFiles(folder, 0, files);
        var res = { files: 0, found: 0, added: 0 };
        for (var i = 0; i < files.length; i++) {
            var r = importFlowFile(files[i]);
            if (r.found) res.files++;
            res.found += r.found;
            res.added += r.added;
        }
        return res;
    }

    function flowLibraryFolder() {
        return new Folder(Folder.userData.fsName + "/aescripts/flow/libraries");
    }

    function bezForSegment(curve, mode, i) {
        var n = curve.segs.length;
        var reversed = false;
        var local = i % n;
        if (mode === "reverse") reversed = true;
        if (mode === "alternate") reversed = (Math.floor(i / n) % 2) === 1;
        if (!reversed) return curve.segs[local];
        return mirrorBez(curve.segs[n - 1 - local]);
    }

    function midTimeFor(curve, mode, group) {
        var t = curve.mid[0];
        var reversed = false;
        if (mode === "reverse") reversed = true;
        if (mode === "alternate") reversed = (group % 2) === 1;
        if (reversed) t = 1 - t;
        return t;
    }

    function valueDelta(a, b) {
        if (a instanceof Array) {
            var d = [];
            for (var i = 0; i < a.length; i++) d.push(b[i] - a[i]);
            return d;
        }
        return [b - a];
    }

    function vecLength(d) {
        var s = 0;
        for (var i = 0; i < d.length; i++) s += d[i] * d[i];
        return Math.sqrt(s);
    }

    function applyBezToSegment(p, k1, k2, bez) {
        var t1 = p.keyTime(k1), t2 = p.keyTime(k2);
        var dt = t2 - t1;
        if (dt <= 0) return false;

        var x1 = clampNum(bez[0], 0.001, 1), y1 = bez[1];
        var x2 = clampNum(bez[2], 0, 0.999), y2 = bez[3];
        var inflOut = clampNum(x1 * 100, 0.1, 100);
        var inflIn = clampNum((1 - x2) * 100, 0.1, 100);
        var slopeOut = y1 / x1;
        var slopeIn = (1 - y2) / (1 - x2);

        var d = valueDelta(p.keyValue(k1), p.keyValue(k2));
        var outArr = [], inArr = [];
        var nDims = p.keyOutTemporalEase(k1).length;

        if (p.isSpatial) {
            var dist = vecLength(d);
            outArr.push(new KeyframeEase(Math.max(0, slopeOut * dist / dt), inflOut));
            inArr.push(new KeyframeEase(Math.max(0, slopeIn * dist / dt), inflIn));
        } else {
            for (var i = 0; i < nDims; i++) {
                var di = (i < d.length) ? d[i] : 0;
                outArr.push(new KeyframeEase(slopeOut * di / dt, inflOut));
                inArr.push(new KeyframeEase(slopeIn * di / dt, inflIn));
            }
        }

        var BEZ = KeyframeInterpolationType.BEZIER;
        p.setInterpolationTypeAtKey(k1, p.keyInInterpolationType(k1), BEZ);
        p.setInterpolationTypeAtKey(k2, BEZ, p.keyOutInterpolationType(k2));
        try { p.setTemporalContinuousAtKey(k1, false); p.setTemporalAutoBezierAtKey(k1, false); } catch (e) {}
        try { p.setTemporalContinuousAtKey(k2, false); p.setTemporalAutoBezierAtKey(k2, false); } catch (e2) {}

        p.setTemporalEaseAtKey(k1, p.keyInTemporalEase(k1), outArr);
        p.setTemporalEaseAtKey(k2, inArr, p.keyOutTemporalEase(k2));
        return true;
    }

    function moveMiddleKey(p, kA, kB, kC, tFrac) {
        var tA = p.keyTime(kA), tC = p.keyTime(kC);
        var newT = tA + tFrac * (tC - tA);
        var fd = 1 / 1000;
        try { fd = p.propertyGroup(p.propertyDepth).containingComp.frameDuration; } catch (e) {}
        if (newT <= tA + fd || newT >= tC - fd) return;
        if (Math.abs(newT - p.keyTime(kB)) < fd / 2) return;
        var data = readKey(p, kB);
        p.removeKey(kB);
        writeKey(p, data, newT, 1);
    }

    function isEasable(p) {
        try {
            var t = p.propertyValueType;
            if (t === PropertyValueType.NO_VALUE || t === PropertyValueType.MARKER ||
                t === PropertyValueType.TEXT_DOCUMENT || t === PropertyValueType.SHAPE ||
                t === PropertyValueType.CUSTOM_VALUE || t === PropertyValueType.LAYER_INDEX ||
                t === PropertyValueType.MASK_INDEX) return false;
            return true;
        } catch (e) {
            return false;
        }
    }

    function keyDim(v, dim) {
        if (v instanceof Array) return v[dim < 0 ? 0 : dim];
        return v;
    }

    function readBezFromSegment(p, k1, k2, dim) {
        var dt = p.keyTime(k2) - p.keyTime(k1);
        var LIN = KeyframeInterpolationType.LINEAR;
        var HOLD = KeyframeInterpolationType.HOLD;
        if (p.keyOutInterpolationType(k1) === HOLD) return null;
        if (dt <= 0) return null;
        var outLinear = p.keyOutInterpolationType(k1) === LIN;
        var inLinear = p.keyInInterpolationType(k2) === LIN;

        var D;
        if (dim < 0) D = vecLength(valueDelta(p.keyValue(k1), p.keyValue(k2)));
        else D = keyDim(p.keyValue(k2), dim) - keyDim(p.keyValue(k1), dim);

        var eo = p.keyOutTemporalEase(k1), ei = p.keyInTemporalEase(k2);
        var di = (dim < 0) ? 0 : Math.min(dim, eo.length - 1);
        var x1 = eo[di].influence / 100, x2 = 1 - ei[di].influence / 100;
        var y1, y2;
        if (Math.abs(D) < 1e-9) {
            y1 = 0; y2 = 1;
        } else {
            y1 = eo[di].speed * x1 * dt / D;
            y2 = 1 - ei[di].speed * (1 - x2) * dt / D;
        }
        if (outLinear) { x1 = 0.3333; y1 = 0.3333; }
        if (inLinear) { x2 = 0.6667; y2 = 0.6667; }
        return [round4(clampNum(x1, 0, 1)), round4(clampNum(y1, -3, 4)), round4(clampNum(x2, 0, 1)), round4(clampNum(y2, -3, 4))];
    }

    function readCurveFromSelection(comp) {
        var props = comp.selectedProperties;
        for (var i = 0; i < props.length; i++) {
            var p = props[i];
            if (p.propertyType !== PropertyType.PROPERTY) continue;
            var sel = p.selectedKeys;
            if (!sel || sel.length < 2 || !isEasable(p)) continue;
            var keys = [];
            for (var j = 0; j < sel.length; j++) keys.push(sel[j]);
            keys.sort(function (a, b) { return a - b; });

            var dim = -1;
            if (!p.isSpatial) {
                var v1 = p.keyValue(keys[0]), v2 = p.keyValue(keys[1]);
                dim = 0;
                if (v1 instanceof Array) {
                    var best = -1;
                    for (var d = 0; d < v1.length; d++) {
                        var m = Math.abs(v2[d] - v1[d]);
                        if (m > best) { best = m; dim = d; }
                    }
                }
            }

            var c = defaultCurve();
            var b1 = readBezFromSegment(p, keys[0], keys[1], dim);
            if (!b1) return { error: "Les keyframes s\u00e9lectionn\u00e9es sont en maintien (hold) : rien \u00e0 lire." };
            if (keys.length >= 3) {
                var b2 = readBezFromSegment(p, keys[1], keys[2], dim);
                if (b2) {
                    var t0 = p.keyTime(keys[0]), t2 = p.keyTime(keys[2]);
                    var a0, a1, a2;
                    if (dim < 0) {
                        a0 = 0;
                        a1 = vecLength(valueDelta(p.keyValue(keys[0]), p.keyValue(keys[1])));
                        a2 = vecLength(valueDelta(p.keyValue(keys[0]), p.keyValue(keys[2])));
                    } else {
                        a0 = keyDim(p.keyValue(keys[0]), dim);
                        a1 = keyDim(p.keyValue(keys[1]), dim);
                        a2 = keyDim(p.keyValue(keys[2]), dim);
                    }
                    var span = a1 - a0;
                    c.keys = 3;
                    c.segs = [b1, b2];
                    c.mid = [round4(clampNum((p.keyTime(keys[1]) - t0) / (t2 - t0), 0.05, 0.95)), 1];
                    c.end = (Math.abs(span) < 1e-9) ? 0 : round4(clampNum((a2 - a0) / span, -1, 2));
                    fixThreeKeyValues(c);
                    return { curve: c, prop: p.name };
                }
            }
            c.segs = [b1];
            return { curve: c, prop: p.name };
        }
        return { error: "S\u00e9lectionne au moins 2 keyframes sur une propri\u00e9t\u00e9 (dans la timeline)." };
    }

    function applyCurveToSelection(comp, curve, mode, placeMid) {
        var props = comp.selectedProperties;
        var res = { props: 0, segs: 0, skipped: 0 };
        for (var i = 0; i < props.length; i++) {
            var p = props[i];
            if (p.propertyType !== PropertyType.PROPERTY) continue;
            var sel = p.selectedKeys;
            if (!sel || sel.length < 2) continue;
            if (!isEasable(p)) { res.skipped++; continue; }
            var keys = [];
            for (var j = 0; j < sel.length; j++) keys.push(sel[j]);
            keys.sort(function (a, b) { return a - b; });

            if (curve.keys === 3 && placeMid) {
                for (var g = 0; g + 2 < keys.length; g += 2) {
                    moveMiddleKey(p, keys[g], keys[g + 1], keys[g + 2], midTimeFor(curve, mode, g / 2));
                }
            }
            for (var s = 0; s + 1 < keys.length; s++) {
                if (applyBezToSegment(p, keys[s], keys[s + 1], bezForSegment(curve, mode, s))) res.segs++;
            }
            res.props++;
        }
        return res;
    }

    function out(o) { return toJSON(o); }
    function ok(msg, data) { var o = { ok: true, msg: msg || "" }; if (data !== undefined) o.data = data; return out(o); }
    function fail(msg) { return out({ ok: false, msg: msg }); }
    function needComp() {
        var c = getActiveComp();
        if (!c) throw new Error("Ouvre d'abord une composition.");
        return c;
    }
    function undoable(name, fn) {
        app.beginUndoGroup(name);
        try { return fn(); }
        finally { app.endUndoGroup(); }
    }
    function arg(s) { return (typeof s === "string") ? parseJSONSafe(s) : s; }

    var API = {};

    function mirrorLayer(L) {
        var sc = L.property("ADBE Transform Group").property("ADBE Scale");
        if (!sc || sc.expressionEnabled) return false;
        function flip(v) { var o = [-v[0], v[1]]; if (v.length > 2) o.push(v[2]); return o; }
        if (sc.numKeys > 0) { for (var k = 1; k <= sc.numKeys; k++) sc.setValueAtKey(k, flip(sc.keyValue(k))); }
        else sc.setValue(flip(sc.value));
        return true;
    }

    API.reverse = function () {
        try {
            var comp = needComp();
            var sel = comp.selectedLayers, src = [], i;
            for (i = 0; i < sel.length; i++) src.push(sel[i]);
            if (!src.length) return fail("S\u00e9lectionne d'abord un ou plusieurs calques.");
            return undoable("Miroir", function () {
                var n = 0;
                for (i = 0; i < src.length; i++) { try { if (mirrorLayer(src[i])) n++; } catch (e1) {} }
                var m = n + " calque(s) en miroir.";
                if (n < src.length) m += " " + (src.length - n) + " n'a (n'ont) pas pu \u00eatre retourn\u00e9(s).";
                return ok(m);
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    API.duplicate = function () {
        try {
            var comp = needComp();
            var sel = comp.selectedLayers, src = [], i;
            for (i = 0; i < sel.length; i++) src.push(sel[i]);
            if (!src.length) return fail("S\u00e9lectionne d'abord un ou plusieurs calques.");
            return undoable("Dupliquer", function () {
                var dups = [];
                for (i = 0; i < src.length; i++) dups.push(src[i].duplicate());
                for (i = 0; i < src.length; i++) src[i].selected = false;
                for (i = 0; i < dups.length; i++) dups[i].selected = true;
                return ok(dups.length + " calque(s) dupliqu\u00e9(s).");
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    API.solid = function (hexJson) {
        try {
            var comp = needComp();
            var hex = String(arg(hexJson) || "#000000").replace("#", "");
            if (!/^[0-9a-fA-F]{6}$/.test(hex)) hex = "000000";
            hex = hex.toUpperCase();
            var col = [parseInt(hex.substr(0, 2), 16) / 255, parseInt(hex.substr(2, 2), 16) / 255, parseInt(hex.substr(4, 2), 16) / 255];
            var sel = comp.selectedLayers, targets = [], i;
            for (i = 0; i < sel.length; i++) targets.push(sel[i]);
            return undoable("Solide", function () {
                var made = [];
                function mk() { return comp.layers.addSolid(col, "Solide #" + hex, comp.width, comp.height, comp.pixelAspect, comp.duration); }
                if (!targets.length) {
                    var L0 = mk();
                    L0.startTime = 0; L0.inPoint = 0; L0.outPoint = comp.duration;
                    made.push(L0);
                } else {
                    for (i = 0; i < targets.length; i++) {
                        var src = targets[i], inP = src.inPoint, outP = src.outPoint;
                        if (outP - inP <= 0) continue;
                        var L = mk();
                        L.startTime = inP; L.inPoint = inP; L.outPoint = outP;
                        L.moveBefore(src);
                        made.push(L);
                    }
                }
                deselectAll(comp);
                for (i = 0; i < made.length; i++) made[i].selected = true;
                return ok(made.length + " solide(s) #" + hex + " cr\u00e9\u00e9(s)" + (targets.length ? "." : " sur toute la composition."));
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    function imagesFolder(name) {
        name = name || "AuraScript Images";
        var root = app.project.rootFolder;
        for (var i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            if (it instanceof FolderItem && it.name === name && it.parentFolder === root) return it;
        }
        return app.project.items.addFolder(name);
    }

    API.importImage = function (pathJson, atZero) {
        try {
            var comp = needComp();
            var f = new File(String(arg(pathJson)));
            if (!f.exists) return fail("Fichier image introuvable.");
            var sel = comp.selectedLayers, top = null, i;
            for (i = 0; i < sel.length; i++) if (!top || sel[i].index < top.index) top = sel[i];
            var t = atZero ? 0 : comp.time;
            return undoable("Coller l'image", function () {
                var io = new ImportOptions(f);
                var item = app.project.importFile(io);
                var isVideo = item.duration > 0 && !item.mainSource.isStill;
                try { item.parentFolder = imagesFolder(isVideo ? "AuraScript Vid\u00e9os" : "AuraScript Images"); } catch (e1) {}
                var L = comp.layers.add(item);
                var len = L.outPoint - L.inPoint;
                if (!(len > 0)) len = comp.duration;
                L.startTime = t;
                L.inPoint = t;
                L.outPoint = Math.min(comp.duration, t + len);
                if (top) { try { L.moveBefore(top); } catch (e2) {} }
                var w = item.width, h = item.height;
                if (w > comp.width || h > comp.height) {
                    var k = Math.min(comp.width / w, comp.height / h) * 100;
                    L.property("ADBE Transform Group").property("ADBE Scale").setValue([k, k]);
                }
                L.property("ADBE Transform Group").property("ADBE Position").setValue([comp.width / 2, comp.height / 2]);
                deselectAll(comp);
                L.selected = true;
                return ok((isVideo ? "Vid\u00e9o coll\u00e9e : " : "Image coll\u00e9e : ") + item.name + " (" + w + "\u00d7" + h + ").");
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    function lastKeyTime(group) {
        var m = -1;
        for (var i = 1; i <= group.numProperties; i++) {
            var p = null;
            try { p = group.property(i); } catch (e) { p = null; }
            if (!p) continue;
            try {
                if (p.propertyType === PropertyType.PROPERTY) {
                    if (p.numKeys > 0) { var k = p.keyTime(p.numKeys); if (k > m) m = k; }
                } else {
                    var c = lastKeyTime(p); if (c > m) m = c;
                }
            } catch (e2) {}
        }
        return m;
    }

    API.fxPickFiles = function () {
        var filter = isWindows() ? "Presets After Effects:*.ffx" : function (f) { return (f instanceof Folder) || /\.ffx$/i.test(f.name); };
        var files = File.openDialog("Choisis un ou plusieurs presets .ffx", filter, true);
        if (!files) return ok("", []);
        if (!(files instanceof Array)) files = [files];
        var out = [];
        for (var i = 0; i < files.length; i++) if (/\.ffx$/i.test(files[i].name)) out.push(files[i].fsName);
        return ok("", out);
    };

    API.fxPickFolder = function () {
        var f = Folder.selectDialog("Choisis le dossier qui contient tes presets .ffx");
        return ok("", f ? f.fsName : "");
    };

    // ---- Presets enregistres dans l'extension (effets du calque, sans fichier .ffx) ----
    function capProp(p, t0) {
        var o = { m: p.matchName };
        if (p.propertyType === PropertyType.PROPERTY) {
            var vt = p.propertyValueType;
            if (vt === PropertyValueType.NO_VALUE || vt === PropertyValueType.CUSTOM_VALUE || vt === PropertyValueType.SHAPE || vt === PropertyValueType.TEXT_DOCUMENT || vt === PropertyValueType.MARKER || vt === PropertyValueType.LAYER_INDEX || vt === PropertyValueType.MASK_INDEX) return null;
            try { if (!p.canSetValue && !p.canSetExpression) return null; } catch (e0) {}
            if (p.numKeys > 0) {
                o.k = [];
                for (var k = 1; k <= p.numKeys; k++) {
                    var key = { t: p.keyTime(k) - t0, v: p.keyValue(k) };
                    try {
                        key.ii = p.keyInInterpolationType(k); key.oi = p.keyOutInterpolationType(k);
                        var ie = p.keyInTemporalEase(k), oe = p.keyOutTemporalEase(k), a = [], b = [], j;
                        for (j = 0; j < ie.length; j++) a.push([ie[j].speed, ie[j].influence]);
                        for (j = 0; j < oe.length; j++) b.push([oe[j].speed, oe[j].influence]);
                        key.ie = a; key.oe = b;
                    } catch (e1) {}
                    o.k.push(key);
                }
            } else {
                try { o.v = p.value; } catch (e2) { return null; }
            }
            try { if (p.expression && p.expressionEnabled) o.x = p.expression; } catch (e3) {}
            return o;
        }
        o.c = [];
        for (var i = 1; i <= p.numProperties; i++) {
            var ch = capProp(p.property(i), t0);
            o.c.push(ch);
        }
        return o;
    }
    function firstKeyTime(g, best) {
        for (var i = 1; i <= g.numProperties; i++) {
            var p = g.property(i);
            if (p.propertyType === PropertyType.PROPERTY) { try { if (p.numKeys > 0 && p.keyTime(1) < best) best = p.keyTime(1); } catch (e) {} }
            else best = firstKeyTime(p, best);
        }
        return best;
    }
    API.fxCapture = function () {
        try {
            var comp = needComp(), sel = comp.selectedLayers;
            if (!sel.length) return fail("S\u00e9lectionne d'abord le calque dont tu veux garder les effets.");
            var lay = sel[0], fxg = lay.property("ADBE Effect Parade");
            if (!fxg || !fxg.numProperties) return fail("Le calque \u00ab " + lay.name + " \u00bb n'a aucun effet \u00e0 enregistrer.");
            var t0 = firstKeyTime(fxg, 1e9);
            if (t0 > 1e8) t0 = 0;
            var effects = [];
            for (var i = 1; i <= fxg.numProperties; i++) {
                var e = fxg.property(i), c = capProp(e, t0);
                effects.push({ m: e.matchName, n: e.name, on: e.enabled, c: c ? c.c : [] });
            }
            return ok("", { name: lay.name, effects: effects });
        } catch (e) { return fail("Erreur : " + e.message); }
    };
    function putProp(p, o, t) {
        if (!o || !p) return;
        if (o.c) {
            for (var i = 0; i < o.c.length && i < p.numProperties; i++) {
                var ch = p.property(i + 1);
                if (o.c[i] && ch && ch.matchName === o.c[i].m) putProp(ch, o.c[i], t);
            }
            return;
        }
        try {
            if (o.k && o.k.length) {
                while (p.numKeys > 0) p.removeKey(1);
                for (var k = 0; k < o.k.length; k++) p.setValueAtTime(t + o.k[k].t, o.k[k].v);
                for (k = 0; k < o.k.length; k++) {
                    var K = o.k[k], idx = k + 1;
                    try {
                        if (K.ie && K.oe) {
                            var a = [], b = [], j;
                            for (j = 0; j < K.ie.length; j++) a.push(new KeyframeEase(K.ie[j][0], Math.max(0.1, Math.min(100, K.ie[j][1]))));
                            for (j = 0; j < K.oe.length; j++) b.push(new KeyframeEase(K.oe[j][0], Math.max(0.1, Math.min(100, K.oe[j][1]))));
                            p.setTemporalEaseAtKey(idx, a, b);
                        }
                        if (K.ii && K.oi) p.setInterpolationTypeAtKey(idx, K.ii, K.oi);
                    } catch (e1) {}
                }
            } else if (o.v !== undefined) p.setValue(o.v);
        } catch (e2) {}
        try { if (o.x) p.expression = o.x; } catch (e3) {}
    }
    API.fxApplyData = function (dataJson, nameJson) {
        try {
            var comp = needComp(), d = arg(dataJson), name = String(arg(nameJson) || "Preset");
            if (!d || !(d.effects instanceof Array)) return fail("Preset vide.");
            var sel = comp.selectedLayers, targets = [], i, t = comp.time;
            for (i = 0; i < sel.length; i++) targets.push(sel[i]);
            return undoable("Preset : " + name, function () {
                var made = false;
                if (!targets.length) {
                    deselectAll(comp);
                    var lay = newLayerByCommand(comp, ["Adjustment Layer", "Calque d'effets", "Calque d\u2019effets"], 2279, isAdjustment);
                    if (!lay) { lay = comp.layers.addSolid([1, 1, 1], name, comp.width, comp.height, comp.pixelAspect, comp.duration); lay.adjustmentLayer = true; }
                    lay.startTime = 0; lay.inPoint = 0; lay.outPoint = comp.duration;
                    try { lay.name = name; } catch (e0) {}
                    targets.push(lay); made = true;
                }
                var miss = 0;
                for (i = 0; i < targets.length; i++) {
                    var fxg = targets[i].property("ADBE Effect Parade");
                    for (var j = 0; j < d.effects.length; j++) {
                        var E = d.effects[j], fx = null;
                        try { fx = fxg.addProperty(E.m); } catch (e1) { fx = null; }
                        if (!fx) { miss++; continue; }
                        try { fx.name = E.n; } catch (e2) {}
                        putProp(fx, { c: E.c }, t);
                        try { fx.enabled = E.on !== false; } catch (e3) {}
                    }
                }
                deselectAll(comp);
                for (i = 0; i < targets.length; i++) targets[i].selected = true;
                comp.time = t;
                var msg = made ? "\u00ab " + name + " \u00bb mis sur un nouveau calque d'effet." : "\u00ab " + name + " \u00bb appliqu\u00e9 sur " + targets.length + " calque(s).";
                if (miss) msg += " (" + miss + " effet(s) introuvable(s) dans ton After Effects : plugin manquant ?)";
                return ok(msg);
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    API.fxApply = function (pathJson) {
        try {
            var comp = needComp();
            var f = new File(String(arg(pathJson)));
            if (!f.exists) return fail("Fichier de preset introuvable :\n" + f.fsName);
            var name = decodeURI(f.name).replace(/\.ffx$/i, "");
            var sel = comp.selectedLayers, targets = [], i;
            for (i = 0; i < sel.length; i++) targets.push(sel[i]);
            var t = comp.time;
            return undoable("Preset : " + name, function () {
                if (targets.length) {
                    for (i = 0; i < targets.length; i++) {
                        deselectAll(comp);
                        targets[i].selected = true;
                        comp.time = t;
                        targets[i].applyPreset(f);
                    }
                    deselectAll(comp);
                    for (i = 0; i < targets.length; i++) targets[i].selected = true;
                    comp.time = t;
                    return ok("\u00ab " + name + " \u00bb appliqu\u00e9 sur " + targets.length + " calque(s).");
                }
                deselectAll(comp);
                var lay = newLayerByCommand(comp, ["Adjustment Layer", "Calque d'effets", "Calque d\u2019effets"], 2279, isAdjustment);
                if (!lay) {
                    lay = comp.layers.addSolid([1, 1, 1], name, comp.width, comp.height, comp.pixelAspect, comp.duration);
                    lay.adjustmentLayer = true;
                }
                lay.startTime = 0; lay.inPoint = 0; lay.outPoint = comp.duration;
                try { lay.name = name; } catch (e1) {}
                deselectAll(comp);
                lay.selected = true;
                comp.time = t;
                lay.applyPreset(f);
                var fd = comp.frameDuration, end = lastKeyTime(lay);
                lay.inPoint = t;
                lay.outPoint = (end > t + fd / 2) ? Math.min(comp.duration, end + fd) : comp.duration;
                comp.time = t;
                deselectAll(comp);
                lay.selected = true;
                return ok("\u00ab " + name + " \u00bb mis sur un nouveau calque d'effet.");
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    function findCompById(id) {
        for (var i = 1; i <= app.project.numItems; i++) { var it = app.project.item(i); if (it instanceof CompItem && it.id === id) return it; }
        return null;
    }

    API.videoLayers = function () {
        try {
            var comp = needComp();
            var sel = comp.selectedLayers, out = [];
            for (var i = 0; i < sel.length; i++) {
                var L = sel[i];
                try {
                    if (L.hasAudio && L.hasVideo && L.source && L.source.file) out.push({ compId: comp.id, index: L.index, name: L.name, path: L.source.file.fsName });
                } catch (e) {}
            }
            if (!out.length) return fail("S\u00e9lectionne la vid\u00e9o TikTok (un calque vid\u00e9o avec du son) dans la timeline.");
            return ok("", out);
        } catch (e) { return fail(e.message); }
    };

    API.placeAudio = function (compId, index, audioJson) {
        try {
            var comp = findCompById(compId);
            if (!comp) return fail("Composition introuvable.");
            var src = comp.layer(index);
            var f = new File(String(arg(audioJson)));
            if (!f.exists) return fail("Fichier audio introuvable.");
            return undoable("Extraire l'audio", function () {
                var item = app.project.importFile(new ImportOptions(f));
                try { item.parentFolder = imagesFolder("AuraScript Audio"); } catch (e1) {}
                var A = comp.layers.add(item);
                try { A.stretch = src.stretch; } catch (e2) {}
                A.startTime = src.startTime;
                A.inPoint = src.inPoint;
                A.outPoint = src.outPoint;
                A.moveAfter(src);
                try { A.name = "Audio - " + src.name; } catch (e3) {}
                try { src.audioEnabled = false; } catch (e4) {}
                deselectAll(comp);
                A.selected = true;
                return ok("Audio extrait : \u00ab " + A.name + " \u00bb (le son de la vid\u00e9o est coup\u00e9).");
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    API.splitAudio = function () {
        try {
            var comp = needComp();
            var sel = comp.selectedLayers, src = [], i;
            for (i = 0; i < sel.length; i++) { try { if (sel[i].hasAudio && sel[i].hasVideo) src.push(sel[i]); } catch (e) {} }
            if (!src.length) return fail("S\u00e9lectionne la vid\u00e9o TikTok (un calque vid\u00e9o avec du son) dans la timeline.");
            return undoable("Extraire l'audio", function () {
                var made = [];
                for (i = 0; i < src.length; i++) {
                    var A = src[i].duplicate();
                    A.moveAfter(src[i]);
                    A.enabled = false;
                    A.audioEnabled = true;
                    try { A.name = "Audio - " + src[i].name; } catch (e1) {}
                    src[i].audioEnabled = false;
                    made.push(A);
                }
                deselectAll(comp);
                for (i = 0; i < made.length; i++) made[i].selected = true;
                return ok(made.length + " audio(s) extrait(s).");
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    API.speed = function (factor) {
        try {
            var comp = needComp();
            var sel = comp.selectedLayers, src = [], i;
            for (i = 0; i < sel.length; i++) src.push(sel[i]);
            if (!src.length) return fail("S\u00e9lectionne d'abord un ou plusieurs calques.");
            factor = Number(factor);
            if (!(factor > 0)) return fail("Vitesse invalide.");
            var label = factor > 1 ? "Acc\u00e9l\u00e9rer x" + factor : "Ralentir x" + Math.round(1 / factor);
            return undoable(label, function () {
                var done = 0, skipped = 0;
                for (i = 0; i < src.length; i++) {
                    var L = src[i];
                    try {
                        if (L.locked) { skipped++; continue; }
                        var oldS = L.stretch, newS = oldS / factor;
                        if (Math.abs(newS) > 9900 || Math.abs(newS) < 1) { skipped++; continue; }
                        var inP = L.inPoint, outP = L.outPoint;
                        var srcIn = (inP - L.startTime) / (oldS / 100);
                        L.stretch = newS;
                        L.startTime = inP - srcIn * (newS / 100);
                        L.inPoint = inP;
                        L.outPoint = inP + (outP - inP) / factor;
                        done++;
                    } catch (e1) { skipped++; }
                }
                var m = done + " calque(s) " + (factor > 1 ? "acc\u00e9l\u00e9r\u00e9(s) x" + factor : "ralenti(s) x" + Math.round(1 / factor)) + ".";
                if (skipped) m += " " + skipped + " ignor\u00e9(s) (verrouill\u00e9 ou limite de vitesse).";
                return ok(m);
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    API.bgPickImage = function () {
        var filter = isWindows() ? "Images:*.png;*.jpg;*.jpeg;*.gif;*.bmp;*.webp" : function (f) { return (f instanceof Folder) || /\.(png|jpe?g|gif|bmp|webp)$/i.test(f.name); };
        var f = File.openDialog("Choisis une image de fond", filter, false);
        return ok("", f ? f.fsName : "");
    };

    API.fitLayers = function (modeJson) {
        try {
            var comp = needComp();
            var mode = String(arg(modeJson) || "fit");
            var sel = comp.selectedLayers, src = [], i;
            for (i = 0; i < sel.length; i++) src.push(sel[i]);
            if (!src.length) return fail("S\u00e9lectionne d'abord la vid\u00e9o ou l'image \u00e0 redimensionner.");
            return undoable(mode === "fill" ? "Remplir la compo" : "Ajuster \u00e0 la compo", function () {
                var done = 0, skipped = 0, info = "";
                for (i = 0; i < src.length; i++) {
                    var L = src[i];
                    try {
                        var w = 0, h = 0, par = 1;
                        if (L.source && L.source.width) { w = L.source.width; h = L.source.height; par = L.source.pixelAspect || 1; }
                        else { var rc = L.sourceRectAtTime(comp.time, false); w = rc.width; h = rc.height; }
                        if (!(w > 0 && h > 0)) { skipped++; continue; }
                        var vw = w * par / (comp.pixelAspect || 1);
                        var k = (mode === "fill" ? Math.max(comp.width / vw, comp.height / h) : Math.min(comp.width / vw, comp.height / h)) * 100;
                        var tr = L.property("ADBE Transform Group");
                        var sc = tr.property("ADBE Scale"), ap = tr.property("ADBE Anchor Point"), pos = tr.property("ADBE Position");
                        if (sc.numKeys > 0 || sc.expressionEnabled) { skipped++; continue; }
                        var old = sc.value, sx = old[0] < 0 ? -k : k, sy = old[1] < 0 ? -k : k;
                        var nv = [sx, sy]; if (old.length > 2) nv.push(old[2]);
                        sc.setValue(nv);
                        if (L.source && L.source.width && ap.numKeys === 0 && !ap.expressionEnabled) {
                            var a = [w / 2, h / 2]; if (ap.value.length > 2) a.push(0); ap.setValue(a);
                        }
                        if (!pos.dimensionsSeparated && pos.numKeys === 0 && !pos.expressionEnabled) {
                            var c = [comp.width / 2, comp.height / 2]; if (pos.value.length > 2) c.push(pos.value[2]); pos.setValue(c);
                        }
                        done++;
                        if (!info) info = " (" + w + "\u00d7" + h + " \u2192 " + comp.width + "\u00d7" + comp.height + ", " + Math.round(k * 10) / 10 + " %)";
                    } catch (e1) { skipped++; }
                }
                var m = done + " calque(s) " + (mode === "fill" ? "remplissent la compo" : "ajust\u00e9(s) \u00e0 la compo") + (done === 1 ? info : "") + ".";
                if (skipped) m += " " + skipped + " ignor\u00e9(s) (\u00e9chelle anim\u00e9e ou calque sans taille).";
                return ok(m);
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    function styleCmdIds(names, fallback) {
        var ids = [];
        for (var i = 0; i < names.length; i++) { try { var id = app.findMenuCommandId(names[i]); if (id && ids.join(",").indexOf(String(id)) < 0) ids.push(id); } catch (e) {} }
        if (ids.join(",").indexOf(String(fallback)) < 0) ids.push(fallback);
        return ids;
    }
    function styleGroup(layer, match) {
        try { var g = layer.property("ADBE Layer Styles").property(match); return g; } catch (e) { return null; }
    }
    function styleOn(layer, match) {
        var g = styleGroup(layer, match);
        try { return !!(g && g.enabled && layer.property("ADBE Layer Styles").enabled); } catch (e) { return false; }
    }
    function addLayerStyle(comp, layer, match, names, fallback) {
        if (styleOn(layer, match)) return true;
        deselectAll(comp); layer.selected = true;
        var ids = styleCmdIds(names, fallback);
        for (var i = 0; i < ids.length; i++) {
            try { app.executeCommand(ids[i]); } catch (e) {}
            if (styleOn(layer, match)) return true;
        }
        return false;
    }
    function setStyleProp(layer, groupMatch, propMatch, value) {
        try { var p = styleGroup(layer, groupMatch).property(propMatch); if (p && p.numKeys === 0) { p.setValue(value); return true; } } catch (e) {}
        return false;
    }
    API.styledText = function (sizeArg) {
        try {
            var comp = needComp();
            var size = parseFloat(arg(sizeArg)); if (!(size >= 0)) size = 5; if (size > 250) size = 250;
            var sel = comp.selectedLayers, texts = [], others = [], i;
            for (i = 0; i < sel.length; i++) { if (sel[i] instanceof TextLayer) texts.push(sel[i]); else others.push(sel[i]); }
            return undoable("Texte incrustation", function () {
                var created = 0;
                if (!texts.length) {
                    if (others.length) {
                        for (i = 0; i < others.length; i++) { texts.push(createSpanLayerFor(comp, others[i], "text")); created++; }
                    } else {
                        var t = comp.layers.addText("Texte");
                        var prop = getTextDocProp(t), td = prop.value;
                        td.justification = ParagraphJustification.CENTER_JUSTIFY;
                        try { td.fontSize = Math.round(comp.height / 8); } catch (eF) {}
                        prop.setValue(td);
                        centerTextLayer(t, comp);
                        texts.push(t); created++;
                    }
                }
                var okB = 0, okG = 0;
                for (i = 0; i < texts.length; i++) {
                    var L = texts[i];
                    if (addLayerStyle(comp, L, "bevelEmboss/enabled", ["Bevel and Emboss", "Biseautage et estampage"], 9004)) {
                        okB++;
                        setStyleProp(L, "bevelEmboss/enabled", "bevelEmboss/blur", size);
                    }
                    try { L.blendingMode = BlendingMode.OVERLAY; okG++; } catch (eM) {}
                }
                deselectAll(comp);
                for (i = 0; i < texts.length; i++) texts[i].selected = true;
                if (!okB && !okG) return fail("Impossible d'ajouter les styles de calque. Essaie : Calque > Styles de calque > Biseautage et estampage.");
                var m = (created ? created + " texte(s) cr\u00e9\u00e9(s)" : texts.length + " texte(s) mis \u00e0 jour") +
                    " : biseautage et estampage (taille " + size + ") + mode Incrustation.";
                if (okB < texts.length || okG < texts.length) m += " Certains r\u00e9glages n'ont pas pu \u00eatre appliqu\u00e9s.";
                return ok(m);
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    var EDGE_MATTES = { alpha: "ALPHA", alphaInv: "ALPHA_INVERTED", luma: "LUMA", lumaInv: "LUMA_INVERTED" };
    function edgeMakeText(comp, txt, widthPct, above) {
        var T = comp.layers.addText(txt);
        var prop = getTextDocProp(T), td = prop.value;
        td.justification = ParagraphJustification.CENTER_JUSTIFY;
        td.applyFill = true; td.fillColor = [1, 1, 1];
        try { td.applyStroke = false; } catch (e0) {}
        td.fontSize = 100;
        prop.setValue(td);
        var r = T.sourceRectAtTime(above.inPoint, false);
        if (r.width > 0 && r.height > 0) {
            var k = Math.min(comp.width * widthPct / r.width, comp.height * 0.7 / r.height);
            td = prop.value; td.fontSize = Math.max(4, Math.min(1296, Math.round(100 * k))); prop.setValue(td);
        }
        T.inPoint = above.inPoint; T.outPoint = above.outPoint;
        centerTextLayer(T, comp);
        return T;
    }
    function edgeKey(L) { return (typeof L.id === "number") ? "i" + L.id : "x" + L.index; }
    function edgeLayer(comp, key) {
        if (!key) return null;
        key = String(key); var n = parseInt(key.substring(1), 10), i;
        if (key.charAt(0) === "x") return (n >= 1 && n <= comp.numLayers) ? comp.layer(n) : null;
        for (i = 1; i <= comp.numLayers; i++) { try { if (comp.layer(i).id === n) return comp.layer(i); } catch (e) {} }
        return null;
    }
    API.edgeLayers = function () {
        try {
            var comp = app.project.activeItem;
            if (!(comp instanceof CompItem)) return ok("", { comp: "", layers: [] });
            var out = [], i;
            for (i = 1; i <= comp.numLayers; i++) {
                var L = comp.layer(i), kind = "other";
                if (L instanceof TextLayer) kind = "text";
                else if (L instanceof ShapeLayer) kind = "shape";
                else if (L instanceof AVLayer && L.source && L.hasVideo) kind = "video";
                out.push({ key: edgeKey(L), index: i, name: L.name, kind: kind, sel: L.selected });
            }
            return ok("", { comp: comp.name, layers: out });
        } catch (e) { return fail("Erreur : " + e.message); }
    };
    API.edgeText = function (optsJson) {
        try {
            var comp = needComp();
            var o = arg(optsJson) || {};
            var txt = String(o.text || "").replace(/^\s+|\s+$/g, "");
            var M = null, i;
            if (o.matteKey) {
                M = edgeLayer(comp, o.matteKey);
                if (!M) return fail("Le calque choisi pour le cache n'existe plus dans cette compo. Rafra\u00eechis la liste.");
            }
            var mt = TrackMatteType[EDGE_MATTES[o.matte] || "ALPHA"];
            var ffx = o.ffx ? new File(String(o.ffx)) : null;
            if (!ffx) return fail("Ce preset n'a pas de fichier .ffx : fais clic droit dessus pour en choisir un.");
            if (!ffx.exists) return fail("Fichier preset introuvable : " + String(o.ffx));
            var vids = [];
            if (o.videoKey) {
                var VV = edgeLayer(comp, o.videoKey);
                if (!VV) return fail("La vid\u00e9o choisie n'existe plus dans cette compo. Rafra\u00eechis la liste.");
                vids.push(VV);
            } else {
                var sel = comp.selectedLayers;
                for (i = 0; i < sel.length; i++) {
                    var L = sel[i];
                    if (L !== M && L instanceof AVLayer && L.source && L.hasVideo && !(L instanceof TextLayer)) vids.push(L);
                }
            }
            if (!vids.length) return fail("S\u00e9lectionne d'abord la vid\u00e9o dans la timeline (ou choisis-la dans la liste \u00ab Vid\u00e9o \u00bb), puis clique sur le preset.");
            for (i = 0; i < vids.length; i++) if (vids[i] === M) return fail("La vid\u00e9o et le cache ne peuvent pas \u00eatre le m\u00eame calque.");
            var label = M ? M.name : "";
            var t = comp.time;
            return undoable("Edge Detect Text", function () {
                var made = [];
                for (i = 0; i < vids.length; i++) {
                    var V = vids[i];
                    var E = V;
                    deselectAll(comp); E.selected = true; comp.time = t;
                    E.applyPreset(ffx);
                    var T = M;
                    if (!T) { made.push(E); continue; }
                    if (typeof E.setTrackMatte === "function") {
                        E.setTrackMatte(T, mt);
                    } else {
                        if (T.index !== E.index - 1) T.moveBefore(E);
                        E.trackMatteType = mt;
                    }
                    try { T.enabled = false; } catch (eV) {}
                    made.push(T); made.push(E);
                }
                comp.time = t;
                deselectAll(comp);
                for (i = 0; i < made.length; i++) made[i].selected = true;
                var pc = null;
                if (o.precomp) {
                    try { pc = precomposeSelected(comp); if (pc) pc.name = uniqueCompName("EDGE - " + (label || vids[0].name)); } catch (eC) { pc = null; }
                }
                var m = "\u00ab " + (o.name || "Edge") + " \u00bb appliqu\u00e9 sur \u00ab " + vids[0].name + " \u00bb" + (vids.length > 1 ? " (+" + (vids.length - 1) + ")" : "") +
                    (M ? ", cache : \u00ab " + label + " \u00bb." : ".") + (pc ? " Precomp \u00ab " + pc.name + " \u00bb cr\u00e9\u00e9." : (o.precomp ? " (Precomp impossible.)" : ""));
                return ok(m);
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    API.bevelSelected = function (sizeArg) {
        try {
            var comp = needComp();
            var size = parseFloat(arg(sizeArg)); if (!(size >= 0)) size = 5; if (size > 250) size = 250;
            var sel = comp.selectedLayers, src = [], i;
            for (i = 0; i < sel.length; i++) if (!(sel[i] instanceof CameraLayer) && !(sel[i] instanceof LightLayer)) src.push(sel[i]);
            if (!src.length) return fail("S\u00e9lectionne d'abord un ou plusieurs calques.");
            return undoable("Biseautage et estampage", function () {
                var done = 0;
                for (i = 0; i < src.length; i++) {
                    if (addLayerStyle(comp, src[i], "bevelEmboss/enabled", ["Bevel and Emboss", "Biseautage et estampage"], 9004)) {
                        done++;
                        setStyleProp(src[i], "bevelEmboss/enabled", "bevelEmboss/blur", size);
                    }
                }
                deselectAll(comp);
                for (i = 0; i < src.length; i++) src[i].selected = true;
                if (!done) return fail("Impossible d'ajouter le biseautage. Essaie : Calque > Styles de calque > Biseautage et estampage.");
                return ok("Biseautage et estampage (taille " + size + ") sur " + done + " calque(s)." + (done < src.length ? " " + (src.length - done) + " ignor\u00e9(s)." : ""));
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    API.fastPreview = function () {
        try {
            var comp = needComp();
            var key = "fp_" + comp.id, saved = null;
            try { if (app.settings.haveSetting("AuraScript", key)) saved = app.settings.getSetting("AuraScript", key); } catch (e0) {}
            if (saved) {
                var o = null; try { o = eval("(" + saved + ")"); } catch (e1) {}
                if (o) {
                    try { comp.resolutionFactor = o.res; } catch (e2) {}
                    try { comp.motionBlur = o.mb; } catch (e3) {}
                    try { comp.frameBlending = o.fb; } catch (e4) {}
                    try { comp.draft3d = o.d3; } catch (e5) {}
                }
                try { app.settings.saveSetting("AuraScript", key, ""); } catch (e6) {}
                return ok("Lecture fluide d\u00e9sactiv\u00e9e : qualit\u00e9 normale remise.", { on: false });
            }
            var prev = { res: [comp.resolutionFactor[0], comp.resolutionFactor[1]], mb: comp.motionBlur, fb: comp.frameBlending, d3: false };
            try { prev.d3 = comp.draft3d; } catch (e7) {}
            app.settings.saveSetting("AuraScript", key, "{res:[" + prev.res[0] + "," + prev.res[1] + "],mb:" + prev.mb + ",fb:" + prev.fb + ",d3:" + prev.d3 + "}");
            var f = comp.width >= 2500 ? 4 : 2;
            comp.resolutionFactor = [f, f];
            comp.motionBlur = false;
            comp.frameBlending = false;
            try { comp.draft3d = true; } catch (e8) {}
            return ok("Lecture fluide activ\u00e9e : r\u00e9solution " + (f === 2 ? "1/2" : "1/4") + ", flou de mouvement et fusion d'images coup\u00e9s pendant la preview. Reclique pour revenir en qualit\u00e9 normale (\u00e0 faire avant l'export).", { on: true });
        } catch (e) { return fail("Erreur : " + e.message); }
    };
    API.fastPreviewState = function () {
        try {
            var comp = app.project.activeItem; if (!(comp instanceof CompItem)) return ok("", { on: false });
            var v = ""; try { if (app.settings.haveSetting("AuraScript", "fp_" + comp.id)) v = app.settings.getSetting("AuraScript", "fp_" + comp.id); } catch (e) {}
            return ok("", { on: !!v });
        } catch (e) { return ok("", { on: false }); }
    };

    API.purgeRam = function () {
        try {
            try { app.purge(PurgeTarget.IMAGE_CACHES); } catch (e1) {}
            try { app.purge(PurgeTarget.SNAPSHOT_CACHES); } catch (e2) {}
            try { $.gc(); } catch (e3) {}
            return ok("RAM lib\u00e9r\u00e9e : cache d'images d'After Effects vid\u00e9 (l'historique Ctrl+Z est gard\u00e9).");
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    var VALO_TAG = "AURAVALO";
    API.valoPick = function () {
        var filter = isWindows() ? "Vid\u00e9os:*.mp4;*.mov;*.mkv;*.avi;*.webm;*.m4v,Tous les fichiers:*.*" : function (f) { return (f instanceof Folder) || /\.(mp4|mov|mkv|avi|webm|m4v)$/i.test(f.name); };
        var files = File.openDialog("Choisis tes clips Valorant", filter, true);
        if (!files) return ok("", []);
        if (!(files instanceof Array)) files = [files];
        var out = [];
        for (var i = 0; i < files.length; i++) out.push({ path: files[i].fsName, name: decodeURI(files[i].name).replace(/\.[^.]+$/, "") });
        return ok("", out);
    };
    API.valoReadLayer = function () {
        try {
            var comp = needComp(), L = comp.selectedLayers[0];
            if (!L || !L.source || !L.source.file) return fail("S\u00e9lectionne d'abord le clip dans la timeline.");
            var a = L.inPoint - L.startTime, b = L.outPoint - L.startTime;
            if (L.timeRemapEnabled) { var tr = L.property("ADBE Time Remapping"); a = tr.valueAtTime(L.inPoint, false); b = tr.valueAtTime(L.outPoint - comp.frameDuration, false); }
            return ok("In / out lus sur \u00ab " + L.name + " \u00bb.", { inT: Math.round(Math.min(a, b) * 1000) / 1000, outT: Math.round(Math.max(a, b) * 1000) / 1000, path: L.source.file.fsName });
        } catch (e) { return fail("Erreur : " + e.message); }
    };
    function valoConform(it) {
        try {
            var ms = it.mainSource, fr = ms.conformFrameRate || it.frameRate || ms.nativeFrameRate, rf = Math.round(fr);
            if (rf > 0 && Math.abs(fr - rf) > 0.0005 && Math.abs(fr - rf) < 0.5) ms.conformFrameRate = rf;
        } catch (e) {}
        return it;
    }
    function valoFootage(path) {
        var f = new File(path); if (!f.exists) return null;
        for (var i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            try { if (it instanceof FootageItem && it.file && it.file.fsName === f.fsName) return valoConform(it); } catch (e) {}
        }
        var item = app.project.importFile(new ImportOptions(f));
        try { item.parentFolder = app.project.rootFolder; } catch (e2) {}
        return valoConform(item);
    }
    function valoUnfold() {
        for (var j = app.project.numItems; j >= 1; j--) {
            try {
                var x = app.project.item(j);
                if (!(x instanceof FolderItem) || (x.name !== "AuraScript Valo" && x.name !== "AuraScript Clips")) continue;
                for (var k = x.numItems; k >= 1; k--) { try { x.item(k).parentFolder = app.project.rootFolder; } catch (e1) {} }
                if (x.numItems === 0) x.remove();
            } catch (e) {}
        }
    }
    function valoRemapOff(comp) {
        if (!(comp instanceof CompItem)) return;
        for (var i = 1; i <= comp.numLayers; i++) {
            try {
                var L = comp.layer(i), cm = String(L.comment);
                if (cm.indexOf(VALO_TAG) !== 0 || cm.indexOf(VALO_TAG + ":G") === 0) continue;
                var m = cm.match(/\|r0=([0-9.eE+-]+)/), mi = cm.match(/\|ip=([0-9.eE+-]+)/), off = cm.indexOf("|off") >= 0;
                if (L.timeRemapEnabled) {
                    var p = L.property("ADBE Time Remapping");
                    if (p.numKeys < 1) continue;
                    var r = Math.round(p.valueAtTime(L.inPoint, false) * 100000) / 100000, ip = Math.round(L.inPoint * 100000) / 100000;
                    if (!m || parseFloat(m[1]) !== r || !mi || parseFloat(mi[1]) !== ip || off)
                        L.comment = cm.replace(/\|r0=[^|]*/g, "").replace(/\|ip=[^|]*/g, "").replace("|off", "") + "|r0=" + r + "|ip=" + ip;
                    continue;
                }
                if (!m || off) continue;
                var r0 = parseFloat(m[1]), inP = mi ? parseFloat(mi[1]) : L.inPoint, outP = L.outPoint;
                L.startTime = inP - r0;
                L.inPoint = inP;
                L.outPoint = Math.min(Math.max(outP, inP + comp.frameDuration), L.startTime + L.source.duration);
                try { L.frameBlendingType = FrameBlendingType.NO_FRAME_BLEND; } catch (eFb) {}
                L.comment = cm + "|off";
            } catch (e) {}
        }
    }
    function valoMissing() {
        var list = [], i, it, fold = null;
        for (i = 1; i <= app.project.numItems; i++) {
            it = app.project.item(i);
            try { if (it instanceof FootageItem && it.footageMissing && it.parentFolder.name !== "! Inconnus") list.push(it); } catch (e) {}
        }
        if (!list.length) return 0;
        for (i = 1; i <= app.project.numItems; i++) { it = app.project.item(i); if (it instanceof FolderItem && it.name === "! Inconnus") { fold = it; break; } }
        if (!fold) fold = app.project.items.addFolder("! Inconnus");
        for (i = 0; i < list.length; i++) { try { list[i].parentFolder = fold; } catch (e2) {} }
        return list.length;
    }
    function valoProxies() {
        try { valoUnfold(); } catch (eU) {}
        try { valoMissing(); } catch (eM) {}
        var i, it, ps;
        for (i = 1; i <= app.project.numItems; i++) {
            try {
                it = app.project.item(i);
                if (!(it instanceof FootageItem) || !it.proxySource) continue;
                ps = it.proxySource.file ? String(it.proxySource.file.fsName).toLowerCase() : "";
                if (ps.indexOf("aurascript") >= 0 && ps.indexOf("aeproxy") >= 0) it.setProxyToNone();
            } catch (e) {}
        }
    }
    function valoSig(p) {
        var a = [];
        for (var k = 1; k <= p.numKeys; k++) a.push(Math.round(p.keyTime(k) * 1000) + "_" + Math.round(p.keyValue(k) * 1000));
        return a.join(",");
    }
    var VALO_CLAMP = "// AuraScript clamp\nvar d = Math.max(0, source.duration - source.frameDuration);\nclamp(value, 0, d);";
    function valoClamp(L) {
        try {
            var p = L.property("ADBE Time Remapping"), ex = String(p.expression);
            if (ex === VALO_CLAMP && p.expressionEnabled) return;
            if (ex && (ex.indexOf("// AuraScript") !== 0 || ex.indexOf("// AuraScript courbe") === 0)) return;
            p.expression = VALO_CLAMP; p.expressionEnabled = true;
        } catch (e) {}
    }
    function valoPreroll(comp) {
        if (!(comp instanceof CompItem)) return;
        var fd = comp.frameDuration;
        for (var i = 1; i <= comp.numLayers; i++) {
            try {
                var L = comp.layer(i), cm = String(L.comment);
                if (cm.indexOf(VALO_TAG) !== 0 || cm.indexOf(VALO_TAG + ":G") === 0 || !L.timeRemapEnabled) continue;
                var p = L.property("ADBE Time Remapping"), pre = cm.indexOf("|pre=1") >= 0, k0 = pre ? 2 : 1;
                valoClamp(L);
                if (p.numKeys < k0 + 1) continue;
                var tK = p.keyTime(k0), vK = p.keyValue(k0);
                var firstT = p.keyTime(1);
                if (L.inPoint >= firstT - fd / 2) continue;
                var tN = Math.max(L.inPoint, tK - vK), vN = Math.max(0, vK - (tK - tN));
                if (pre) p.removeKey(1);
                if (tN >= tK - fd / 2) { if (pre) L.comment = cm.replace("|pre=1", ""); continue; }
                var idx = p.addKey(tN);
                p.setValueAtKey(idx, vN);
                p.setInterpolationTypeAtKey(idx, KeyframeInterpolationType.LINEAR, KeyframeInterpolationType.LINEAR);
                try { p.setInterpolationTypeAtKey(idx + 1, KeyframeInterpolationType.LINEAR, p.keyOutInterpolationType(idx + 1)); } catch (eI) {}
                if (!pre) L.comment = cm + "|pre=1";
            } catch (e) {}
        }
    }
    function valoCurveFix(comp) {
        if (!(comp instanceof CompItem)) return;
        for (var i = 1; i <= comp.numLayers; i++) {
            try {
                var L = comp.layer(i), cm = String(L.comment);
                if (cm.indexOf(VALO_TAG) !== 0 || !L.timeRemapEnabled) continue;
                var p = L.property("ADBE Time Remapping"), segs = null, m = cm.match(/\|cs=([^|]*)/);
                if (m) {
                    segs = [];
                    var parts = m[1].split(";");
                    for (var a = 0; a < parts.length; a++) { var nn = parts[a].split(","); if (nn.length === 4) segs.push([parseFloat(nn[0]), parseFloat(nn[1]), parseFloat(nn[2]), parseFloat(nn[3])]); }
                } else {
                    var ex = String(p.expression);
                    if (ex.indexOf("// AuraScript courbe") !== 0) continue;
                    var em = ex.match(/var S=\[(.*)\];/);
                    if (!em) continue;
                    segs = [];
                    var gs = em[1].match(/\[[^\[\]]+\]/g) || [];
                    for (var b = 0; b < gs.length; b++) { var ns = gs[b].replace(/[\[\]]/g, "").split(","); if (ns.length === 4) segs.push([parseFloat(ns[0]), parseFloat(ns[1]), parseFloat(ns[2]), parseFloat(ns[3])]); }
                }
                if (!segs || !segs.length || p.numKeys < 2) continue;
                var km = cm.match(/\|kt=([^|]*)/), sig = valoSig(p);
                var hadEx = String(p.expression).indexOf("// AuraScript courbe") === 0;
                if (!hadEx) valoClamp(L);
                if (km && km[1] === sig && !hadEx) continue;
                if (hadEx) { try { p.expression = ""; } catch (eE) {} valoClamp(L); }
                var pm = cm.match(/\|pre=1/) ? 1 : 0;
                for (var s2 = 1 + pm; s2 < p.numKeys; s2++) applyBezToSegment(p, s2, s2 + 1, segs[(s2 - 1 - pm) % segs.length]);
                var cs = [];
                for (var c2 = 0; c2 < segs.length; c2++) cs.push(segs[c2].join(","));
                L.comment = cm.replace(/\|cs=[^|]*/g, "").replace(/\|kt=[^|]*/g, "") + "|cs=" + cs.join(";") + "|kt=" + valoSig(p);
            } catch (e) {}
        }
    }
    function valoCurveExpr(curve) {
        var S = [];
        for (var i = 0; i < curve.segs.length; i++) { var g = curve.segs[i]; S.push("[" + [g[0], g[1], g[2], g[3]].join(",") + "]"); }
        return "// AuraScript courbe\n" +
            "var S=[" + S.join(",") + "];\n" +
            "function bz(a,b,s){return 3*a*s*(1-s)*(1-s)+3*b*s*s*(1-s)+s*s*s;}\n" +
            "var n=numKeys,r=value;\n" +
            "if(n>=2&&time>key(1).time&&time<key(n).time){var i=1;while(i<n-1&&key(i+1).time<=time)i++;\n" +
            "var t0=key(i).time,t1=key(i+1).time,v0=key(i).value,v1=key(i+1).value,g=S[(i-1)%S.length];\n" +
            "var u=(time-t0)/(t1-t0),lo=0,hi=1,m=u;for(var k=0;k<24;k++){m=(lo+hi)/2;if(bz(g[0],g[2],m)<u)lo=m;else hi=m;}\n" +
            "r=v0+(v1-v0)*bz(g[1],g[3],m);}\n" +
            "r;";
    }
    function valoCurveOnLayer(L, curve) {
        if (!L.timeRemapEnabled) return 0;
        var p = L.property("ADBE Time Remapping"), n = p.numKeys;
        if (n < 2) return 0;
        if (curve.keys === 3 && n === 3 && String(L.comment).split("|")[0] === VALO_TAG) moveMiddleKey(p, 1, 2, 3, midTimeFor(curve, "normal", 0));
        var segs = 0;
        for (var s = 1; s < p.numKeys; s++) if (applyBezToSegment(p, s, s + 1, bezForSegment(curve, "normal", s - 1))) segs++;
        try { if (String(p.expression).indexOf("// AuraScript courbe") === 0) p.expression = ""; } catch (eX) {}
        valoClamp(L);
        try {
            var cm = String(L.comment).replace(/\|cs=[^|]*/g, "").replace(/\|kt=[^|]*/g, ""), cs = [];
            for (var q = 0; q < curve.segs.length; q++) cs.push(curve.segs[q].join(","));
            L.comment = cm + "|cs=" + cs.join(";") + "|kt=" + valoSig(p);
        } catch (eC) {}
        return segs;
    }
    function valoMarkers(comp) {
        var ts = [], i, k;
        try { var cm = comp.markerProperty; for (k = 1; k <= cm.numKeys; k++) ts.push(cm.keyTime(k)); } catch (e) {}
        if (ts.length < 2) for (i = 1; i <= comp.numLayers; i++) {
            var L = comp.layer(i);
            try {
                if (L.hasAudio && !L.hasVideo) { var mp = L.property("ADBE Marker"); for (k = 1; k <= mp.numKeys; k++) ts.push(mp.keyTime(k)); }
            } catch (e2) {}
        }
        ts.sort(function (a, b) { return a - b; });
        var out = [];
        for (i = 0; i < ts.length; i++) if (!out.length || ts[i] - out[out.length - 1] > comp.frameDuration / 2) out.push(ts[i]);
        return out;
    }
    API.valoInsert = function (optsJson) {
        try {
            var comp = needComp(), o = arg(optsJson) || {}, fd = comp.frameDuration, i;
            var item = valoFootage(String(o.path || ""));
            if (!item) return fail("Fichier introuvable : " + o.path);
            valoProxies(o.proxies);
            var marks = valoMarkers(comp), used = [];
            for (i = 1; i <= comp.numLayers; i++) {
                var Ly = comp.layer(i), isV = false;
                if (String(Ly.comment).indexOf(VALO_TAG + ":G") === 0) continue;
                try { if (o.ignore instanceof Array && Ly.source && Ly.source.file) { var lp = String(Ly.source.file.fsName).toLowerCase(), ig = false; for (var gi = 0; gi < o.ignore.length; gi++) if (String(o.ignore[gi]).replace(/\//g, "\\").toLowerCase() === lp) ig = true; if (ig) continue; } } catch (eG) {}
                try { isV = String(Ly.comment).indexOf(VALO_TAG) === 0 || (Ly.hasVideo && Ly.source && (Ly.source instanceof FootageItem) && !Ly.source.mainSource.isStill && !(Ly.source.mainSource instanceof SolidSource) && !Ly.adjustmentLayer); } catch (eV) {}
                if (isV) used.push([Ly.inPoint, Ly.outPoint, String(Ly.comment).indexOf(VALO_TAG) === 0]);
            }
            function isUsed(t) {
                for (var u = 0; u < used.length; u++) {
                    var u0 = used[u][0], u1 = used[u][1];
                    if (!used[u][2] && u1 - u0 > 8) continue;
                    if (Math.abs(t - u0) <= fd) return true;
                    if (t > u0 && t < u1 - fd / 2) return true;
                }
                return false;
            }
            var t = null, next = null, mi;
            var lastIn = -1e9, selL = null;
            try { var sls = comp.selectedLayers; if (sls && sls.length) { selL = sls[0]; for (var si = 1; si < sls.length; si++) if (sls[si].inPoint > selL.inPoint) selL = sls[si]; } } catch (eS) {}
            if (selL && String(selL.comment).indexOf("AURAPIN") === 0) selL = null;
            if (selL) lastIn = selL.inPoint;
            var mStart = 0;
            if (selL) { for (mi = 0; mi < marks.length; mi++) if (marks[mi] >= selL.outPoint - fd / 2 && !isUsed(marks[mi])) break; mStart = mi < marks.length ? mi : 0; }
            if (!o.atCursor) for (mi = mStart; mi < marks.length; mi++) if (marks[mi] > lastIn + fd / 2 && !isUsed(marks[mi])) { t = marks[mi]; next = (mi + 1 < marks.length) ? marks[mi + 1] : null; break; }
            var onMarker = t !== null;
            if (!onMarker) t = comp.time;
            var srcLen = item.duration || 1;
            var a = Math.max(0, Math.min(srcLen, parseFloat(o.inT) || 0));
            var b = (o.outT === null || o.outT === undefined || o.outT === "") ? srcLen : Math.max(a + fd, Math.min(srcLen, parseFloat(o.outT)));
            var D = parseFloat(o.dur);
            var span = b - a;
            if (o.points instanceof Array && o.points.length >= 2) { var mn = 1e9, mx = -1e9; for (var z = 0; z < o.points.length; z++) { var zv = parseFloat(o.points[z]); if (zv < mn) mn = zv; if (zv > mx) mx = zv; } if (mx > mn) span = mx - mn; }
            if (!(D > 0)) D = (next !== null) ? next - t : span;
            D = Math.max(fd * 2, Math.round(D / fd) * fd);
            return undoable("Valo : poser le clip", function () {
                var L = comp.layers.add(item);
                var pinMax = 0;
                for (var pi2 = 1; pi2 <= comp.numLayers; pi2++) { var PL = comp.layer(pi2); if (PL !== L && String(PL.comment).indexOf(PIN_TAG) === 0) pinMax = pi2; }
                var prevL = null, prevIn = -1e9;
                for (var pv2 = 1; pv2 <= comp.numLayers; pv2++) {
                    var QL = comp.layer(pv2);
                    if (QL === L || String(QL.comment).indexOf(VALO_TAG) !== 0) continue;
                    if (QL.inPoint <= t + fd / 2 && QL.inPoint > prevIn) { prevIn = QL.inPoint; prevL = QL; }
                }
                if (selL) prevL = selL;
                if (prevL) { try { L.moveBefore(prevL); } catch (eQ) {} }
                else if (pinMax) { try { L.moveAfter(comp.layer(pinMax)); } catch (eP) {} }
                try { var pLow = 0; for (var pi3 = 1; pi3 <= comp.numLayers; pi3++) if (String(comp.layer(pi3).comment).indexOf(PIN_TAG) === 0) pLow = pi3; if (pLow && L.index < pLow) L.moveAfter(comp.layer(pLow)); } catch (eP3) {}
                try { deselectAll(comp); if (selL) L.selected = true; } catch (eSel) {}
                L.comment = o.atCursor ? VALO_TAG + ":G" : VALO_TAG;
                try { L.name = (o.name || item.name); } catch (eN) {}
                if (o.remap) {
                    L.startTime = t;
                    if (!L.canSetTimeRemapEnabled) throw new Error("ce clip ne peut pas avoir de remappage temporel");
                    L.timeRemapEnabled = true;
                    var p = L.property("ADBE Time Remapping");
                    var setT = [];
                    var sv = function (tt, vv) { p.setValueAtTime(tt, vv); setT.push(tt); };
                    var c = o.curve ? sanitizeCurve(o.curve) : null;
                    var hit = parseFloat(o.hit), pts = [];
                    if (o.points instanceof Array) for (var q = 0; q < o.points.length; q++) { var pv = parseFloat(o.points[q]); if (pv >= 0 && pv <= srcLen) pts.push(pv); }
                    if (pts.length >= 2) {
                        L.comment = VALO_TAG + (o.atCursor ? ":G" : ":P");
                        var eo = parseFloat(o.endOff), tEnd = t + D, nP = pts.length;
                        var tPen = (eo >= 0 && nP >= 3) ? Math.max(t + fd * (nP - 2), tEnd - Math.max(1, eo) * fd) : null;
                        for (q = 0; q < nP; q++) sv(tPen === null ? t + D * q / (nP - 1) : (q === nP - 1 ? tEnd : t + (tPen - t) * q / (nP - 2)), pts[q]);
                    } else if (c && c.keys === 3) {
                        sv(t, a);
                        sv(t + D * c.mid[0], a + (b - a) * c.mid[1]);
                        sv(t + D, a + (b - a) * c.end);
                    } else if (hit > a && hit < b) {
                        var r = (hit - a) / (b - a);
                        sv(t, a); sv(t + D * r, hit); sv(t + D, b);
                    } else {
                        sv(t, a); sv(t + D, b);
                    }
                    for (var kk = p.numKeys; kk >= 1 && p.numKeys > 2; kk--) {
                        var kt = p.keyTime(kk), mine = false;
                        for (var w = 0; w < setT.length; w++) if (Math.abs(kt - setT[w]) < fd / 2) mine = true;
                        if (!mine) p.removeKey(kk);
                    }
                    L.inPoint = t; L.outPoint = t + D;
                    if (c) valoCurveOnLayer(L, c);
                    try { L.comment = String(L.comment) + "|r0=" + Math.round(p.keyValue(1) * 100000) / 100000; } catch (eR0) {}
                    valoClamp(L);
                } else {
                    L.startTime = t - a;
                    L.inPoint = t; L.outPoint = Math.min(t + D, t + (b - a));
                }
                try { var sw = L.source.width, sh = L.source.height; if (sw && sh && (sw !== comp.width || sh !== comp.height)) { var sc = Math.max(comp.width / sw, comp.height / sh) * 100; L.property("ADBE Transform Group").property("ADBE Scale").setValue([sc, sc]); L.property("ADBE Transform Group").property("ADBE Position").setValue([comp.width / 2, comp.height / 2]); } } catch (eS2) {}
                try { if (L.hasAudio) L.audioEnabled = false; } catch (eA) {}
                try { if (o.cid) L.comment = String(L.comment).replace(/\|id=[^|]*/g, "") + "|id=" + String(o.cid).replace(/[^A-Za-z0-9_-]/g, ""); } catch (eId) {}
                if (o.remap) { try { L.frameBlendingType = FrameBlendingType.PIXEL_MOTION; comp.frameBlending = true; } catch (fbE) {} }
                else { try { L.frameBlendingType = FrameBlendingType.NO_FRAME_BLEND; } catch (fbE2) {} }
                return ok("\u00ab " + L.name + " \u00bb pos\u00e9 " + (onMarker ? "sur le marqueur \u00e0 " : (o.atCursor ? "\u00e0 la barre bleue \u00e0 " : "au curseur (aucun marqueur libre) \u00e0 ")) + (Math.round(t * 100) / 100) + " s.", { t: t });
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };
    API.valoMissingTop = function () {
        try {
            if (!app.project || app.project.numItems === 0) return fail("");
            var list = [], i, it, fold = null;
            for (i = 1; i <= app.project.numItems; i++) {
                it = app.project.item(i);
                try { if (it instanceof FootageItem && it.footageMissing) list.push(it); } catch (e) {}
            }
            if (!list.length) return ok("", 0);
            for (i = 1; i <= app.project.numItems; i++) { it = app.project.item(i); if (it instanceof FolderItem && it.name === "! Inconnus") { fold = it; break; } }
            if (!fold) fold = app.project.items.addFolder("! Inconnus");
            for (i = 0; i < list.length; i++) { try { list[i].parentFolder = fold; } catch (e2) {} }
            return ok(list.length + " fichier(s) introuvable(s) rang\u00e9(s) dans \u00ab ! Inconnus \u00bb en haut du panneau Projet.", list.length);
        } catch (e3) { return fail(""); }
    };
    var PIN_TAG = "AURAPIN";
    API.valoPin = function () {
        var comp = app.project.activeItem;
        if (!(comp instanceof CompItem)) return fail("Ouvre une compo.");
        var sel = comp.selectedLayers;
        if (!sel || !sel.length) {
            var n = 0; for (var i = 1; i <= comp.numLayers; i++) if (String(comp.layer(i).comment).indexOf(PIN_TAG) === 0) n++;
            return fail(n ? n + " calque(s) bloqu\u00e9(s). S\u00e9lectionne un calque pour le bloquer ou le d\u00e9bloquer." : "S\u00e9lectionne le calque \u00e0 bloquer (ta musique ou ta vid\u00e9o du haut).");
        }
        return undoable("Bloquer les calques", function () {
            var on = 0, off = 0;
            for (var k = 0; k < sel.length; k++) {
                var c = String(sel[k].comment);
                if (c.indexOf(PIN_TAG) === 0) { sel[k].comment = c.replace(/^AURAPIN\s?/, ""); off++; }
                else { sel[k].comment = PIN_TAG + (c ? " " + c : ""); on++; }
            }
            return ok(on ? on + " calque(s) bloqu\u00e9(s) : les clips se poseront en dessous." : off + " calque(s) d\u00e9bloqu\u00e9(s).");
        });
    };
    API.valoUsed = function () {
        try {
            var comp = app.project.activeItem, out = [], i, L;
            try { valoProxies(); } catch (eP) {}
            try { valoRemapOff(comp); } catch (eO) {}
            try { if (comp instanceof CompItem) for (var ci = 1; ci <= comp.numLayers; ci++) { var CL = comp.layer(ci); if (String(CL.comment).indexOf(VALO_TAG) === 0 && CL.source instanceof FootageItem) valoConform(CL.source); } } catch (eCf) {}
            try { valoPreroll(comp); } catch (eR) {}
            try { valoCurveFix(comp); } catch (eF) {}
            if (!(comp instanceof CompItem)) return ok("", []);
            for (i = 1; i <= comp.numLayers; i++) {
                L = comp.layer(i);
                try { if (L.source && L.source instanceof FootageItem && L.source.file) { var mId = String(L.comment).match(/\|id=([^|]*)/); out.push({ p: L.source.file.fsName, o: Math.round((L.inPoint - L.startTime) * 1000) / 1000, r: L.timeRemapEnabled ? 1 : 0, id: mId ? mId[1] : "" }); } } catch (e1) {}
            }
            return ok("", out);
        } catch (e) { return ok("", []); }
    };
    API.valoApplyCurve = function (curveJson) {
        try {
            var comp = app.project.activeItem;
            if (!(comp instanceof CompItem)) return ok("Courbe choisie. Elle sera appliqu\u00e9e aux prochains clips pos\u00e9s.");
            var c = sanitizeCurve(arg(curveJson)), n = 0, i;
            return undoable("Valo : courbe " + c.name, function () {
                for (i = 1; i <= comp.numLayers; i++) {
                    var L = comp.layer(i);
                    if ((String(L.comment).indexOf(VALO_TAG) === 0 || L.selected) && L.timeRemapEnabled) { if (valoCurveOnLayer(L, c)) n++; }
                }
                return ok("Courbe \u00ab " + c.name + " \u00bb appliqu\u00e9e \u00e0 " + n + " clip(s).");
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    API.ping = function () { return ok("pong", { ae: app.version, os: $.os }); };

    API.align = function (h, v) {
        try {
            var comp = needComp();
            if (!comp.selectedLayers.length) return fail("S\u00e9lectionne d'abord un ou plusieurs calques.");
            return undoable("Aligner : " + ALIGN_LABELS[v][h], function () {
                var res = alignLayers(comp, h, v);
                var m = res.moved + " calque(s) plac\u00e9(s) : " + ALIGN_LABELS[v][h] + ".";
                if (res.skipped) m += " " + res.skipped + " n'a (n'ont) pas pu \u00eatre d\u00e9plac\u00e9(s).";
                return ok(m);
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    var SPAN_LABELS = { adjust: "Adjustment layer", "null": "Null", text: "Text" };
    API.span = function (kind) {
        try {
            var comp = needComp();
            var sel = comp.selectedLayers, targets = [];
            for (var i = 0; i < sel.length; i++) targets.push(sel[i]);
            if (!targets.length) return fail("Clique d'abord sur une vid\u00e9o (ou un calque) dans la timeline.");
            return undoable(SPAN_LABELS[kind], function () {
                for (var j = 0; j < targets.length; j++) createSpanLayerFor(comp, targets[j], kind);
                return ok(targets.length + " calque(s) \u00ab " + SPAN_LABELS[kind] + " \u00bb cr\u00e9\u00e9(s).");
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    API.precomp = function () {
        try {
            var comp = needComp();
            if (!comp.selectedLayers.length) return fail("S\u00e9lectionne d'abord un ou plusieurs calques.");
            return undoable("Precomp", function () {
                var nc = precomposeSelected(comp);
                return ok(nc ? "Precomp \u00ab " + nc.name + " \u00bb cr\u00e9\u00e9." : "");
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    API.uncomp = function () {
        try {
            var comp = needComp();
            var sel = comp.selectedLayers, targets = [];
            for (var i = 0; i < sel.length; i++) if (sel[i].source && sel[i].source instanceof CompItem) targets.push(sel[i]);
            if (!targets.length) return fail("S\u00e9lectionne un calque precomp dans la timeline.");
            var extras = false;
            for (var j = 0; j < targets.length; j++) if (hasLayerExtras(targets[j])) extras = true;
            if (extras && !confirm("Les effets, animations ou le time remap pos\u00e9s sur le precomp lui-m\u00eame seront perdus. Continuer ?")) return ok("");
            return undoable("D\u00e9precomp", function () {
                var total = 0;
                for (var k = 0; k < targets.length; k++) total += uncompose(comp, targets[k]);
                return ok("D\u00e9precomp : " + total + " calque(s) remis dans la composition.");
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    API.anchor = function () {
        try {
            var comp = needComp();
            if (!comp.selectedLayers.length) return fail("S\u00e9lectionne d'abord un ou plusieurs calques.");
            return undoable("Centrer le point d'ancrage", function () {
                var r = centerAnchors(comp);
                return ok(r.done + " point(s) d'ancrage centr\u00e9(s)." + (r.skipped ? " " + r.skipped + " calque(s) ignor\u00e9(s) (cam\u00e9ra, lumi\u00e8re ou ancre anim\u00e9e)." : ""));
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    API.textCase = function (upper) {
        try {
            var comp = needComp();
            return undoable(upper ? "Majuscule" : "Minuscule", function () {
                var n = changeTextCase(comp, upper);
                if (!n) return fail("S\u00e9lectionne un ou plusieurs calques texte dans la timeline.");
                return ok(n + " texte(s) mis en " + (upper ? "majuscules." : "minuscules."));
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    API.presetsList = function () {
        loadPresets();
        var names = [];
        for (var i = 0; i < presets.length; i++) names.push(presets[i].name);
        return ok("", names);
    };

    API.presetsAdd = function () {
        loadPresets();
        var filter = isWindows() ? "Presets After Effects:*.ffx" : function (f) { return (f instanceof Folder) || /\.ffx$/i.test(f.name); };
        var files = File.openDialog("Choisis un ou plusieurs presets .ffx", filter, true);
        if (!files) return ok("", -1);
        if (!(files instanceof Array)) files = [files];
        var added = 0;
        for (var i = 0; i < files.length; i++) {
            var f = files[i];
            if (!/\.ffx$/i.test(f.name)) continue;
            var exists = false;
            for (var j = 0; j < presets.length; j++) if (presets[j].path === f.fsName) { exists = true; break; }
            if (exists) continue;
            presets.push({ name: decodeURI(f.name).replace(/\.ffx$/i, ""), path: f.fsName });
            added++;
        }
        if (!added) return ok("Aucun nouveau preset ajout\u00e9.", -1);
        savePresets();
        return ok(added + " preset(s) ajout\u00e9(s).", presets.length - 1);
    };

    API.presetsRemove = function (idx) {
        loadPresets();
        if (idx < 0 || idx >= presets.length) return fail("Choisis d'abord un preset dans la liste.");
        presets.splice(idx, 1);
        savePresets();
        return ok("Preset retir\u00e9 de la liste.");
    };

    API.presetApply = function (idx) {
        try {
            loadPresets();
            var preset = presets[idx];
            if (!preset) return fail("Choisis un preset dans la liste (ajoute un .ffx avec \u00ab + \u00bb).");
            var comp = needComp();
            var sel = comp.selectedLayers, texts = [];
            for (var i = 0; i < sel.length; i++) if (sel[i] instanceof TextLayer) texts.push(sel[i]);
            if (!texts.length) return fail("S\u00e9lectionne au moins un calque texte.");
            return undoable("Appliquer preset texte", function () {
                applyPresetToLayers(comp, preset, texts);
                return ok("\u00ab " + preset.name + " \u00bb appliqu\u00e9 \u00e0 " + texts.length + " texte(s).");
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    API.createLyrics = function (textJson, size, presetIdx) {
        try {
            var comp = needComp();
            loadPresets();
            var text = arg(textJson);
            var preset = (presetIdx >= 0) ? presets[presetIdx] : null;
            if (isNaN(size) || size <= 0) size = 150;
            return undoable("Cr\u00e9er les paroles", function () {
                return ok(createLyrics(comp, text, size, preset));
            });
        } catch (e) { return fail(e.message); }
    };

    API.audioLayer = function () {
        try {
            var comp = needComp();
            var sel = comp.selectedLayers, layer = null;
            for (var i = 0; i < sel.length; i++) {
                try { if (sel[i].hasAudio && sel[i].source && sel[i].source.file) { layer = sel[i]; break; } } catch (e) {}
            }
            if (!layer) return fail("S\u00e9lectionne ta musique dans la timeline (le calque audio).");
            var k = 1;
            try { k = layer.stretch / 100; } catch (eK) {}
            if (!k || k < 0) k = 1;
            return ok("", {
                compId: comp.id, layerIndex: layer.index, name: layer.name,
                path: layer.source.file.fsName, fileName: decodeURI(layer.source.file.name),
                srcIn: Math.max(0, (layer.inPoint - layer.startTime) / k),
                srcOut: Math.max(0.2, (layer.outPoint - layer.startTime) / k),
                markers: layer.property("ADBE Marker").numKeys
            });
        } catch (e) { return fail(e.message); }
    };

    API.placeMarkers = function (compId, layerIndex, wordsJson, replace) {
        try {
            var comp = null;
            for (var i = 1; i <= app.project.numItems; i++) {
                var it = app.project.item(i);
                if (it instanceof CompItem && it.id === compId) { comp = it; break; }
            }
            if (!comp) return fail("La composition de la musique est introuvable.");
            var layer = comp.layer(layerIndex);
            var words = arg(wordsJson);
            return undoable("D\u00e9tecter les paroles", function () {
                var n = placeWordMarkers(layer, words, replace);
                try { deselectAll(comp); layer.selected = true; } catch (eSel) {}
                return ok("", n);
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    API.confirm = function (msgJson) { return ok("", confirm(arg(msgJson))); };
    API.alert = function (msgJson) { alert(arg(msgJson)); return ok(""); };
    API.prompt = function (msgJson, defJson) {
        var r = prompt(arg(msgJson), arg(defJson));
        return ok("", r === null ? null : String(r));
    };

    API.curvesList = function () { loadCurveLib(); return ok("", curveLib); };

    API.curveSave = function (curveJson) {
        loadCurveLib();
        var c = sanitizeCurve(arg(curveJson));
        var idx = findCurveIndex(c.id);
        if (idx >= 0) curveLib[idx] = c; else curveLib.push(c);
        if (!saveCurveLib()) return fail("Impossible d'enregistrer la biblioth\u00e8que.\n\nV\u00e9rifie l'option : Pr\u00e9f\u00e9rences > Scripts et expressions > \u00ab Autoriser les scripts \u00e0 \u00e9crire des fichiers et \u00e0 acc\u00e9der au r\u00e9seau \u00bb");
        return ok("Courbe \u00ab " + c.name + " \u00bb enregistr\u00e9e.", c);
    };

    API.curveDelete = function (id) {
        loadCurveLib();
        var idx = findCurveIndex(arg(id));
        if (idx < 0) return fail("Clique d'abord sur une vignette de courbe.");
        curveLib.splice(idx, 1);
        saveCurveLib();
        return ok("Courbe supprim\u00e9e.");
    };

    API.curveImportFlow = function () {
        loadCurveLib();
        var filter = isWindows() ? "Courbes Flow:*.flow;*.json;*.txt,Tous les fichiers:*.*" : function (f) { return (f instanceof Folder) || /\.(flow|json|txt)$/i.test(f.name); };
        var start = flowLibraryFolder(), f = null;
        if (start.exists) {
            try { f = new File(start.fsName + "/x.flow").openDlg("Choisis tes courbes Flow (.flow / .json)", filter, false); }
            catch (e) { f = File.openDialog("Choisis tes courbes Flow (.flow / .json)", filter, false); }
        } else {
            f = File.openDialog("Choisis tes courbes Flow (.flow / .json)", filter, false);
        }
        if (!f) return ok("");
        var r = importFlowFile(f);
        if (!r.found) return fail("Aucune courbe trouv\u00e9e dans ce fichier.");
        saveCurveLib();
        var msg = r.added + " courbe(s) import\u00e9e(s)";
        if (r.found > r.added) msg += " (" + (r.found - r.added) + " d\u00e9j\u00e0 pr\u00e9sente(s))";
        return ok(msg + ".");
    };

    API.curveApply = function (curveJson) {
        try {
            var comp = needComp();
            var c = sanitizeCurve(arg(curveJson));
            return undoable("Courbe : " + (c.name || "sans nom"), function () {
                var res = applyCurveToSelection(comp, c, "normal", false);
                if (!res.segs) return fail("S\u00e9lectionne au moins 2 keyframes sur une propri\u00e9t\u00e9 (dans la timeline).");
                return ok("Courbe appliqu\u00e9e : " + res.segs + " transition(s) sur " + res.props + " propri\u00e9t\u00e9(s).");
            });
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    API.curveRead = function () {
        try {
            var comp = needComp();
            var r = readCurveFromSelection(comp);
            if (r.error) return fail(r.error);
            return ok("Courbe lue sur \u00ab " + r.prop + " \u00bb. Clique sur Enregistrer pour la garder.", r.curve);
        } catch (e) { return fail("Erreur : " + e.message); }
    };

    API.dataFolder = function () { return ok("", Folder.userData.fsName + "/AuraScript"); };

    $.global.AuraAPI = API;

})();
