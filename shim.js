/**
 * 獨立網站版的「轉接頭」:在網頁裡模擬一個 google.script.run,讓 Dashboard.html 原封不動的程式碼
 * 改成透過 fetch() 打 Apps Script 的 JSON API(規格見 程式碼.js 的 handleApiRequest_)。
 * 通行碼只存在這支手機/電腦的瀏覽器裡(localStorage),不寫進公開的程式碼。
 */
(function () {
  const API_URL = 'https://script.google.com/macros/s/AKfycbyToXdJZd0QUIn7lkSucA81tD6_XXXst5w8giayT4apWTj8ddWe9QFVHUe6R5Q9SS-u/exec';
  const TOKEN_KEY = 'ledgerWebApiToken';
  const DATA_CACHE_KEY = 'ledgerWebDashboardCache';
  const DATA_CACHE_TIME_KEY = 'ledgerWebDashboardCacheTime';

  // 每個寫入動作的參數順序,對應 Dashboard.html 裡 google.script.run.xxx(...) 的呼叫方式
  const WRITE_ACTIONS = {
    addLedgerEntry: ['entry'],
    updateLedgerEntry: ['row', 'entry'],
    deleteLedgerEntry: ['row'],
    addStock: ['entry'],
    updateStock: ['row', 'entry'],
    deleteStock: ['row', 'sellPrice'],
    updateAssetAmount: ['row', 'amount']
  };

  function storageGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function storageSet(key, value) {
    try { localStorage.setItem(key, value); return true; } catch (e) { return false; }
  }
  function storageRemove(key) {
    try { localStorage.removeItem(key); } catch (e) { /* 無法存取就算了 */ }
  }

  // 上一次成功讀到的整包儀表板資料:離線打開時先拿來畫面,記帳表單的類別/銀行選單也靠它
  function loadCachedData() {
    try { return JSON.parse(storageGet(DATA_CACHE_KEY) || 'null'); } catch (e) { return null; }
  }
  window.__ledgerWebCachedData = loadCachedData;

  // 網路斷線(fetch 本身失敗)時的錯誤加上 offline 標記,讓記帳表單直接改存離線佇列,不用等 10 秒逾時
  function offlineError() {
    const err = new Error('網路連線失敗,請確認網路後再試');
    err.offline = true;
    return err;
  }

  function showSheetLink(data) {
    const url = data && data.sheetUrl;
    if (!url || url.indexOf('https://docs.google.com/') !== 0) return;
    whenReady(function () {
      const link = document.getElementById('lwSheetLink');
      if (!link) return;
      link.href = url;
      link.style.display = '';
    });
  }

  function parseResponse(res) {
    return res.text().then(function (text) {
      let data;
      try { data = JSON.parse(text); } catch (e) { throw new Error('伺服器回應格式錯誤'); }
      if (data && data.error) {
        if (data.error === '通行碼不正確') {
          storageRemove(TOKEN_KEY);
          showTokenSetup('通行碼不正確,請重新輸入');
        }
        throw new Error(data.error);
      }
      return data;
    });
  }

  function callApi(fnName, args) {
    const token = storageGet(TOKEN_KEY);
    if (!token) {
      showTokenSetup();
      return Promise.reject(new Error('尚未設定通行碼'));
    }

    if (fnName === 'getDashboardData') {
      const url = API_URL + '?action=getDashboardData&token=' + encodeURIComponent(token);
      return fetch(url).then(function (res) {
        return parseResponse(res).then(function (data) {
          if (storageSet(DATA_CACHE_KEY, JSON.stringify(data))) {
            storageSet(DATA_CACHE_TIME_KEY, new Date().toISOString());
          }
          hideOfflineBanner();
          showSheetLink(data);
          return data;
        });
      }, function () {
        const cached = loadCachedData();
        if (cached) {
          showOfflineBanner(storageGet(DATA_CACHE_TIME_KEY));
          showSheetLink(cached);
          return cached;
        }
        throw offlineError();
      });
    }

    const paramNames = WRITE_ACTIONS[fnName];
    if (!paramNames) return Promise.reject(new Error('獨立網站版不支援這個動作:' + fnName));
    const body = { action: fnName, token: token };
    paramNames.forEach(function (name, i) {
      if (args[i] !== undefined) body[name] = args[i];
    });
    // 故意用 text/plain 送 JSON,避開 Apps Script 無法處理的 CORS 預檢請求
    return fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    }).then(parseResponse, function () { throw offlineError(); });
  }

  // 跟真正的 google.script.run 一樣:withSuccessHandler/withFailureHandler 每次都回傳一個新的 runner
  function makeRunner(onSuccess, onFailure) {
    const runner = {
      withSuccessHandler: function (fn) { return makeRunner(fn, onFailure); },
      withFailureHandler: function (fn) { return makeRunner(onSuccess, fn); }
    };
    ['getDashboardData'].concat(Object.keys(WRITE_ACTIONS)).forEach(function (fnName) {
      runner[fnName] = function () {
        const args = Array.prototype.slice.call(arguments);
        callApi(fnName, args).then(function (result) {
          if (onSuccess) onSuccess(result);
        }, function (err) {
          if (onFailure) onFailure(err);
          else console.error(err);
        });
      };
    });
    return runner;
  }

  window.google = { script: { run: makeRunner(null, null) } };

  // ---------- 畫面上的小元件:通行碼設定、離線提示 ----------

  function whenReady(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  function showTokenSetup(message) {
    whenReady(function () {
      if (document.getElementById('ledgerWebSetup')) return;
      const box = document.createElement('div');
      box.id = 'ledgerWebSetup';
      box.innerHTML =
        '<form class="lw-setup-card">' +
        '<h2>初次設定</h2>' +
        '<p>請輸入記帳 API 的通行碼。通行碼只會存在這台裝置的瀏覽器裡。</p>' +
        (message ? '<p class="lw-setup-err"></p>' : '') +
        '<input type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="通行碼" required>' +
        '<button type="submit">儲存並開始使用</button>' +
        '</form>';
      if (message) box.querySelector('.lw-setup-err').textContent = message;
      box.querySelector('form').addEventListener('submit', function (e) {
        e.preventDefault();
        const value = box.querySelector('input').value.trim();
        if (!value) return;
        storageSet(TOKEN_KEY, value);
        location.reload();
      });
      document.body.appendChild(box);
      box.querySelector('input').focus();
    });
  }

  function showOfflineBanner(cachedAt) {
    whenReady(function () {
      let el = document.getElementById('ledgerWebOffline');
      if (!el) {
        el = document.createElement('div');
        el.id = 'ledgerWebOffline';
        document.body.insertBefore(el, document.body.firstChild);
      }
      const when = cachedAt ? new Date(cachedAt).toLocaleString('zh-TW', { hour12: false }) : '';
      el.textContent = '目前離線,顯示的是上次載入的資料' + (when ? '(' + when + ')' : '');
    });
  }

  function hideOfflineBanner() {
    const el = document.getElementById('ledgerWebOffline');
    if (el) el.remove();
  }

  const style = document.createElement('style');
  style.textContent =
    '#ledgerWebSetup{position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.75);display:flex;align-items:center;justify-content:center;padding:16px;}' +
    '.lw-setup-card{background:#17151f;color:#eee;border-radius:12px;padding:20px;max-width:360px;width:100%;display:flex;flex-direction:column;gap:12px;font-size:15px;}' +
    '.lw-setup-card h2{margin:0;font-size:18px;}.lw-setup-card p{margin:0;line-height:1.5;color:#bbb;}' +
    '.lw-setup-card .lw-setup-err{color:#ff8a80;}' +
    '.lw-setup-card input{font-size:16px;padding:10px;border-radius:8px;border:1px solid #444;background:#0a0910;color:#eee;}' +
    '.lw-setup-card button{font-size:16px;padding:10px;border-radius:8px;border:0;background:#c9a227;color:#111;font-weight:600;}' +
    '#ledgerWebOffline{background:#5a4500;color:#ffe9a8;text-align:center;padding:8px 16px;font-size:14px;}';
  document.head.appendChild(style);

  if (!storageGet(TOKEN_KEY)) showTokenSetup();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function (err) { console.warn('Service Worker 註冊失敗', err); });
    });
  }
})();
