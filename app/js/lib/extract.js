/**
 * extract.js — pdf.js ile sayfa metinlerini çıkarır.
 *
 * Ekim 2026 iyileştirmeleri:
 *  - e-Devlet raporları e-imza (CMS/PKCS7) sarmalı içinde iki kopya
 *    (şifresiz + şifreli) olarak gelebilir; dosya %PDF…%%EOF
 *    parçalarına bölünüp sırayla denenir.
 *  - Şifreli tek kopya durumunda `task.onPassword` ile şifre sorulur
 *    (kod 1 = ilk soru, kod 2 = yanlış şifre); iptal edilirse diğer
 *    parçalar denenir.
 *
 * UMD (window.Extract / module.exports) — Node testleri için require ile yüklenir.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Extract = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PDF_SIG = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
  var EOF_SIG = [0x25, 0x25, 0x45, 0x4f, 0x46]; // %%EOF

  /** Metinde byte dizisi arar. */
  function indexOf(hay, needle, from) {
    var n = needle.length;
    var start = from || 0;
    outer: for (var i = start; i <= hay.length - n; i++) {
      for (var j = 0; j < n; j++) {
        if (hay[i + j] !== needle[j]) continue outer;
      }
      return i;
    }
    return -1;
  }

  /**
   * Dosyayı geçerli PDF parçalarına böler.
   * - Normal dosya: tek parça (son %%EOF sonrası artıklar kırpılır).
   * - CMS sarmalı içinde art arda PDF'ler: her biri ayrı parça.
   */
  function splitPdfParts(bytes) {
    var parts = [];
    var pos = 0;
    while (pos < bytes.length) {
      var start = indexOf(bytes, PDF_SIG, pos);
      if (start < 0) break;
      var eof = indexOf(bytes, EOF_SIG, start);
      var end = eof < 0 ? bytes.length : eof + 5;
      if (end < bytes.length && bytes[end] === 0x0d) end++;
      if (end < bytes.length && bytes[end] === 0x0a) end++;
      parts.push(bytes.subarray(start, end));
      pos = end;
    }
    if (!parts.length) parts.push(bytes);
    return parts;
  }

  /** pdf.js kütüphanesini yükler (tarayıcı globali veya Node). */
  function getPdfjs() {
    if (typeof require === 'function') {
      return require('pdfjs-dist/legacy/build/pdf.js');
    }
    return (typeof window !== 'undefined' && window.pdfjsLib) ||
      (typeof self !== 'undefined' && self.pdfjsLib);
  }

  var pdfjsPromise = null;
  function ensureWorker(pdfjs) {
    if (pdfjsPromise) return pdfjsPromise;
    pdfjsPromise = Promise.resolve().then(function () {
      if (pdfjs.GlobalWorkerOptions && !pdfjs.GlobalWorkerOptions.workerSrc) {
        if (typeof require === 'function') {
          pdfjs.GlobalWorkerOptions.workerSrc = require.resolve('pdfjs-dist/legacy/build/pdf.worker.js');
        } else {
          pdfjs.GlobalWorkerOptions.workerSrc =
            (typeof window !== 'undefined' && window.RISK_PDF_WORKER_SRC) || 'js/vendor/pdf.worker.min.js';
        }
      }
      return true;
    });
    return pdfjsPromise;
  }

  function cancelError() {
    var err = new Error('password-cancelled');
    err.cancelled = true;
    return err;
  }

  /** Kullanıcı iptalini Error olarak pdf.js'e iletir (update(Error) → reject). */
  function toError(e) {
    if (e && e.cancelled) return cancelError();
    if (e instanceof Error) return e;
    return new Error(String(e));
  }

  /** Tek bir PDF parçasını şifre denemeleriyle açıp sayfaları çıkarır. */
  function openPart(pdfjs, partBytes, opts, state) {
    return new Promise(function (resolve, reject) {
      var attempts = 0;
      var partCancelled = false;

      function ask(code) {
        // İptal edildiyse aynı parçada tekrar soru sorma (yedek yol dahil).
        if (partCancelled) return Promise.resolve(null);
        return Promise.resolve()
          .then(function () { return opts.onPassword(code); })
          .then(function (pw) {
            if (pw == null) { partCancelled = true; return null; }
            state.password = pw;
            state.passwordUsed = true;
            return pw;
          }, function (err) {
            partCancelled = true;
            throw err;
          });
      }

      function attempt() {
        var task;
        try {
          task = pdfjs.getDocument({
            data: partBytes.slice(0),
            password: state.password,
            isEvalSupported: false
          });
        } catch (e) {
          reject(toError(e));
          return;
        }

        // Birincil yol: pdf.js şifre istediğinde (1=ilk, 2=yanlış).
        task.onPassword = function (update, code) {
          ask(code).then(
            function (pw) {
              if (pw == null) update(cancelError());
              else update(pw);
            },
            function (err) { update(toError(err)); }
          );
        };

        task.promise.then(
          function (doc) {
            // parsePages girdisi: [{items:[{str,x,y,w,h}]}] (koşullu satırlar için)
            var pages = [];
            var chars = 0;
            var chain = Promise.resolve();
            for (var p = 1; p <= doc.numPages; p++) {
              (function (n) {
                chain = chain.then(function () {
                  return doc.getPage(n).then(function (page) {
                    return page.getTextContent();
                  }).then(function (tc) {
                    var items = [];
                    for (var k = 0; k < tc.items.length; k++) {
                      var it = tc.items[k];
                      if (typeof it.str !== 'string') continue;
                      items.push({
                        str: it.str,
                        x: it.transform[4],
                        y: it.transform[5],
                        w: it.width,
                        h: it.height
                      });
                      chars += it.str.length;
                    }
                    pages.push({ items: items });
                  });
                });
              })(p);
            }
            chain.then(function () {
              if (doc.destroy) { try { doc.destroy(); } catch (e) { /* yoksay */ } }
              resolve({ pages: pages, chars: chars });
            }, function (e) {
              if (doc.destroy) { try { doc.destroy(); } catch (e2) { /* yoksay */ } }
              reject(toError(e));
            });
          },
          function (e) {
            // Yedek yol: onPassword tanınmazsa PasswordException gelir;
            // şifreyi sorup password parametresiyle yeniden deneriz.
            if (e && e.name === 'PasswordException' && opts.onPassword && attempts < 10) {
              attempts++;
              ask(e.code || 1).then(
                function (pw) {
                  if (pw == null) { reject(cancelError()); return; }
                  attempt();
                },
                function (err) { reject(toError(err)); }
              );
              return;
            }
            reject(toError(e));
          }
        );
      }

      attempt();
    });
  }

  /**
   * PDF sayfalarını sırasıyla parçalar.
   *
   * @param {Uint8Array|ArrayBuffer} data
   * @param {{password?: string, onPassword?: function(number): Promise<string|null>}} opts
   *   onPassword kodları: 1 = ilk şifre sorusu, 2 = yanlış şifre.
   *   null döndürmek iptal eder (diğer parçalar denenmeye devam eder).
   * @returns {Promise<{pages: string[], meta: Object}>} meta: parts, usedPart,
   *   encrypted, passwordUsed, chars
   */
  function extractPages(data, opts) {
    opts = opts || {};
    var pdfjs = getPdfjs();
    if (!pdfjs || typeof pdfjs.getDocument !== 'function') {
      return Promise.reject(new Error('pdf.js yüklenmedi'));
    }

    var bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    var parts = splitPdfParts(bytes);
    var state = {
      password: opts.password || null,
      passwordUsed: false,
      anyEncrypted: false
    };
    var best = null;
    var bestIndex = -1;
    var cancelled = false;
    var done = false;
    var lastErr = null;

    // İptal sonrası kalan parçalarda şifre sorma (diğer kopyalar denensin).
    var effectiveOpts = {};
    Object.keys(opts).forEach(function (k) { effectiveOpts[k] = opts[k]; });
    if (opts.onPassword) {
      effectiveOpts.onPassword = function (code) {
        if (cancelled) return Promise.resolve(null);
        return opts.onPassword(code);
      };
    }

    parts.forEach(function (part) {
      if (indexOf(part, [0x2f, 0x45, 0x6e, 0x63, 0x72, 0x79, 0x70, 0x74]) >= 0) {
        state.anyEncrypted = true; // /Encrypt sözcüğü (düz metin)
      }
    });

    var chain = Promise.resolve();
    parts.forEach(function (part, index) {
      chain = chain.then(function () {
        if (done) return; // yeterli metin bulundu / iptal edildi
        return ensureWorker(pdfjs).then(function () {
          return openPart(pdfjs, part, effectiveOpts, state);
        }).then(
          function (res) {
            if (!best || res.chars > best.chars) { best = res; bestIndex = index; }
            // Yeterli metin bulunan ilk parçada dur (şifreli kopyaya geçme).
            if (res.chars >= 40) done = true;
          },
          function (e) {
            if (e && e.cancelled) { cancelled = true; return; }
            lastErr = e;
          }
        );
      });
    });

    return chain.then(function () {
      if (best) {
        return {
          pages: best.pages,
          meta: {
            parts: parts.length,
            usedPart: bestIndex,
            encrypted: state.anyEncrypted,
            passwordUsed: state.passwordUsed,
            chars: best.chars
          }
        };
      }
      if (cancelled) throw cancelError();
      throw lastErr || new Error('PDF açılamadı');
    });
  }

  /**
   * Hızlı açılış kontrolü — ana ekranda "PDF seç" öncesi ön yükleme.
   * Dönen: Promise<{ok, info, pages, meta}>
   */
  function preload(data) {
    return extractPages(data, {}).then(
      function (res) {
        return { ok: true, info: 'PDF açıldı', pages: res.pages, meta: res.meta };
      },
      function (err) {
        return {
          ok: false,
          info: err && err.message ? err.message.slice(0, 120) : String(err),
          pages: [],
          meta: {}
        };
      }
    );
  }

  var NO_TEXT_MIN = 40;

  return {
    extractPages: extractPages,
    splitPdfParts: splitPdfParts,
    preload: preload,
    NO_TEXT_MIN: NO_TEXT_MIN
  };
}));
