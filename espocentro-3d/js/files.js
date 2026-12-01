/*
 * Espocentro Padiglione A - Salva / Carica / Ripristina pianta and autosave.
 *
 * Pure part (Node and browser):
 *   AUTOSAVE_KEY  localStorage key of the silent autosave; distinct from the
 *                 "Salva" key (state.js STORAGE_KEY), so Carica returns to the
 *                 last explicit save, not to the current state.
 *   FILE_NAME     'espocentro-layout.json', the downloaded / suggested file.
 *   keyedStorage(storage, key) -> a Storage-like adapter whose getItem /
 *     setItem / removeItem ignore the key they get and use `key`; lets
 *     saveLocal / loadLocal (with their validation) work on the autosave slot.
 *   safeStorage(win) -> win.localStorage or null (the getter itself may throw,
 *     e.g. a SecurityError on file:// or with site data blocked).
 *   hasSaved(storage, key) -> true when a string is stored; never throws.
 *   debounce(fn, ms) -> f() schedules fn after ms of quiet; f.flush() runs a
 *     pending call now. fn errors are swallowed (silent paths never throw).
 *   loadErrorText(error) -> 'Caricamento non riuscito: ' + error.
 *   jointsRestoredText(n) -> "Angoli degli stand ricollegati (n punti
 *     d'incontro)": the status line of the legacy joint migration.
 *
 * Browser part, EC.initFiles() (once only; before the first EC.rebuild):
 *   Restores the autosave into EC.state.layout when it parses (else keeps the
 *   initial layout), silently. Sets EC.onLayoutChanged (called by
 *   EC.refreshWarnings after every edit, load and reset) to: clear #status
 *   (so an old "salvata" message does not linger after later edits), then a
 *   500 ms debounced autosave, flushed on pagehide. Wires the #file-panel buttons and
 *   exposes EC.files:
 *     save()          saveLocal to the Salva slot; when that fails (no or
 *                     throwing localStorage) downloads FILE_NAME instead.
 *     download()      downloads the layout as FILE_NAME (Blob + <a download>).
 *     load(skipConfirm)  the Salva slot when something is stored there, else
 *                     opens the file picker (#load-file; no question yet).
 *     loadFromFile()  opens the file picker.
 *     loadText(text, skipConfirm)  parseLayout; on ok replaces EC.state.layout,
 *                     clears the selection (and cancels a cable drag or an
 *                     armed cable source), EC.rebuild(), EC.refreshWarnings()
 *                     -> true; on error shows it and leaves EC.state.layout as
 *                     it was -> false.
 *     load and loadText (also from the file picker) ask window.confirm after a
 *     successful read and before replacing the current layout, unless
 *     skipConfirm === true (the same bypass as reset); cancelling leaves the
 *     layout as it was, shows "Caricamento annullato..." and returns false.
 *     reset(skipConfirm)  EC.initialLayout() after window.confirm (skipped
 *                     with skipConfirm === true) -> true | false.
 *     AUTOSAVE_KEY.
 *   Every load path (boot restore, load, loadText) runs
 *   EC.migrateLegacyJoints on the parsed layout: a layout saved before joints
 *   existed gets its stand corners joined again, and that load adds
 *   jointsRestoredText(n) to its #status line (on boot, shown after the first
 *   EC.onLayoutChanged clear; the autosave that follows stores the joints).
 *   Every action writes one message to #status (textContent only; class
 *   'error' on failures). The silent paths (boot restore, autosave) never
 *   write a message, except the migration line above, and never throw.
 *
 * Classic script with a UMD tail; load after state.js and warnings.js.
 */
(function () {
  'use strict';

  var AUTOSAVE_KEY = 'espocentro-padiglione-a-v1-autosave';
  var FILE_NAME = 'espocentro-layout.json';
  var AUTOSAVE_MS = 500;
  var MAX_FILE_BYTES = 5 * 1024 * 1024;

  function keyedStorage(storage, key) {
    return {
      getItem: function () { return storage.getItem(key); },
      setItem: function (k, v) { storage.setItem(key, v); },
      removeItem: function () { storage.removeItem(key); }
    };
  }

  function safeStorage(win) {
    try {
      return (win && win.localStorage) || null;
    } catch (e) {
      return null;
    }
  }

  function hasSaved(storage, key) {
    try {
      return !!storage && typeof storage.getItem(key) === 'string';
    } catch (e) {
      return false;
    }
  }

  function debounce(fn, ms) {
    var timer = null;
    function run() {
      timer = null;
      try { fn(); } catch (e) { /* silent */ }
    }
    function f() {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(run, ms);
    }
    f.flush = function () {
      if (timer === null) return;
      clearTimeout(timer);
      run();
    };
    return f;
  }

  function loadErrorText(error) {
    return 'Caricamento non riuscito: ' + error;
  }

  // Status line of the legacy joint migration (state.js migrateLegacyJoints).
  function jointsRestoredText(n) {
    return 'Angoli degli stand ricollegati (' + n + (n === 1 ? " punto d'incontro)" : " punti d'incontro)");
  }

  var API = {
    AUTOSAVE_KEY: AUTOSAVE_KEY,
    FILE_NAME: FILE_NAME,
    keyedStorage: keyedStorage,
    safeStorage: safeStorage,
    hasSaved: hasSaved,
    debounce: debounce,
    loadErrorText: loadErrorText,
    jointsRestoredText: jointsRestoredText
  };

  if (typeof module !== 'undefined') {
    module.exports = API;
    return;
  }

  // ===========================================================================
  // Browser: buttons, status line, autosave
  // ===========================================================================

  function initFiles() {
    var EC = window.EC;
    if (EC.files) return EC.files; // once only
    var status = document.getElementById('status');
    var input = document.getElementById('load-file');

    function storage() {
      return safeStorage(window);
    }
    function autoStorage() {
      var st = storage();
      return st ? keyedStorage(st, AUTOSAVE_KEY) : null;
    }
    function say(text, isError) {
      if (!status) return;
      status.textContent = text;
      status.classList.toggle('error', !!isError);
    }

    // ---- silent: boot restore + autosave --------------------------------
    // Legacy layouts (no joints at all) get their stand corners joined again.
    function migrated(layout) {
      var m = typeof EC.migrateLegacyJoints === 'function' ? EC.migrateLegacyJoints(layout) : { layout: layout, joints: 0 };
      return { layout: m.layout, note: m.joints ? jointsRestoredText(m.joints) : '' };
    }
    var bootNote = '';
    var restored = EC.loadLocal(autoStorage());
    if (restored.ok) {
      var boot = migrated(restored.layout);
      EC.state.layout = boot.layout;
      bootNote = boot.note;
    }

    var autosave = debounce(function () {
      EC.saveLocal(EC.state.layout, autoStorage()); // returns {ok:false} on failure; never throws
    }, AUTOSAVE_MS);
    // Every edit, load and reset ends here: clear the status line now (not in
    // the debounced call, which could wipe a message shown just after), then
    // autosave. load / reset show their own message right after this.
    EC.onLayoutChanged = function () {
      say(bootNote); // '' except right after a boot migration (shown once)
      bootNote = '';
      autosave();
    };
    window.addEventListener('pagehide', function () { autosave.flush(); });

    // ---- actions --------------------------------------------------------
    function download() {
      var url = null;
      try {
        var blob = new Blob([EC.serialize(EC.state.layout)], { type: 'application/json' });
        url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = FILE_NAME;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        return true;
      } catch (e) {
        if (url) URL.revokeObjectURL(url);
        return false;
      }
    }

    function clearSelection() {
      if (EC.editor && typeof EC.editor.select === 'function') EC.editor.select(null);
      if (EC.editor && typeof EC.editor.selectBoard === 'function') EC.editor.selectBoard(null);
      if (EC.editor && typeof EC.editor.selectCable === 'function') EC.editor.selectCable(null);
      if (EC.editor && typeof EC.editor.cancelCable === 'function') EC.editor.cancelCable(); // cable drag / armed source
      EC.state.selection = null;
    }

    // window.confirm unless skipConfirm === true (the bypass hook shared by
    // Ripristina and Carica); a refusal (or a throwing confirm) says so.
    function confirmed(question, skipConfirm) {
      if (skipConfirm === true) return true;
      var ok = false;
      try { ok = window.confirm(question); } catch (e) { ok = false; }
      return ok;
    }
    var LOAD_QUESTION = 'Caricare la pianta? Quella attuale verrà sostituita e le modifiche non salvate andranno perse.';
    var LOAD_CANCELLED = 'Caricamento annullato: la pianta attuale non è cambiata.';

    function apply(layout) {
      EC.state.layout = layout;
      clearSelection(); // after the swap, so the tool panels re-sync on the new layout
      EC.rebuild();
      if (typeof EC.refreshWarnings === 'function') EC.refreshWarnings();
    }

    var files = {
      AUTOSAVE_KEY: AUTOSAVE_KEY,
      save: function () {
        var res = EC.saveLocal(EC.state.layout, storage());
        if (res.ok) {
          say('Pianta salvata nel browser. "Scarica file" la salva anche come ' + FILE_NAME + '.');
          return true;
        }
        if (download()) {
          say('Memoria del browser non disponibile: scaricato il file ' + FILE_NAME + '.');
        } else {
          say('Salvataggio non riuscito: ' + res.error, true);
        }
        return false;
      },
      download: function () {
        var ok = download();
        if (ok) say('Scaricato il file ' + FILE_NAME + '.');
        else say('Download non riuscito.', true);
        return ok;
      },
      load: function (skipConfirm) {
        var st = storage();
        if (!hasSaved(st, EC.STORAGE_KEY)) return files.loadFromFile();
        var res = EC.loadLocal(st);
        if (!res.ok) {
          say(loadErrorText(res.error), true);
          return false;
        }
        if (!confirmed(LOAD_QUESTION, skipConfirm)) {
          say(LOAD_CANCELLED);
          return false;
        }
        var m = migrated(res.layout);
        apply(m.layout);
        say('Pianta salvata caricata.' + (m.note ? ' ' + m.note + '.' : ''));
        return true;
      },
      loadFromFile: function () {
        if (!input) return false;
        input.value = '';
        input.click();
        return true;
      },
      loadText: function (text, skipConfirm) {
        var res = EC.parseLayout(text);
        if (!res.ok) {
          say(loadErrorText(res.error), true);
          return false;
        }
        if (!confirmed(LOAD_QUESTION, skipConfirm)) {
          say(LOAD_CANCELLED);
          return false;
        }
        var mf = migrated(res.layout);
        apply(mf.layout);
        say('Pianta caricata dal file.' + (mf.note ? ' ' + mf.note + '.' : ''));
        return true;
      },
      reset: function (skipConfirm) {
        if (!confirmed('Ripristinare la pianta iniziale? Le modifiche non salvate andranno perse.', skipConfirm)) return false;
        apply(EC.initialLayout());
        say('Pianta iniziale ripristinata.');
        return true;
      }
    };

    if (input) input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      if (!file) return;
      if (file.size > MAX_FILE_BYTES) {
        say(loadErrorText('il file supera 5 MB'), true);
        return;
      }
      var reader = new FileReader();
      reader.onload = function () { files.loadText(String(reader.result)); };
      reader.onerror = function () { say(loadErrorText('impossibile leggere il file'), true); };
      reader.readAsText(file);
    });

    function on(id, fn) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('click', function () { fn(); });
    }
    on('save-layout', files.save);
    on('download-layout', files.download);
    on('load-layout', files.load);
    on('load-file-button', files.loadFromFile);
    on('reset-layout', function () { files.reset(false); });

    EC.files = files;
    return files;
  }

  API.initFiles = initFiles;
  window.EC = Object.assign(window.EC || {}, API);
})();
