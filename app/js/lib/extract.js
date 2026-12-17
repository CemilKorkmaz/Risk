/*
 * PDF -> metin ögeleri (pdf.js). Tarayici ve Node'da kullanilir.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Extract = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function getLib() {
    if (typeof module === 'object' && module.exports) {
      return require('pdfjs-dist/legacy/build/pdf.js');
    }
    if (typeof self !== 'undefined' && self.pdfjsLib) return self.pdfjsLib;
    if (typeof window !== 'undefined' && window.pdfjsLib) return window.pdfjsLib;
    throw new Error('pdf.js yüklenemedi');
  }

  /**
   * @param {ArrayBuffer|Uint8Array} data
   * @param {{onPassword?:Function}} opts
   * @returns {Promise<Array<{items:Array}>>}
   */
  async function extractPages(data, opts) {
    opts = opts || {};
    var pdfjs = getLib();
    if (typeof module !== 'object' || !module.exports) {
      // Tarayıcı: işçi dosyası sayfa ile aynı kökten
      if (!pdfjs.GlobalWorkerOptions.workerSrc) {
        pdfjs.GlobalWorkerOptions.workerSrc = 'js/vendor/pdf.worker.min.js';
      }
    }
    var bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    var task = pdfjs.getDocument({
      data: bytes,
      isEvalSupported: false,
      onPassword: opts.onPassword
        ? function (updatePassword, reason) {
            opts.onPassword(updatePassword, reason);
          }
        : undefined
    });
    var doc = await task.promise;
    try {
      var pages = [];
      for (var i = 1; i <= doc.numPages; i++) {
        var page = await doc.getPage(i);
        var tc = await page.getTextContent();
        pages.push({
          items: tc.items
            .filter(function (it) { return it && typeof it.str === 'string'; })
            .map(function (it) {
              return {
                str: it.str,
                x: it.transform[4],
                y: it.transform[5],
                w: it.width,
                h: it.height
              };
            })
        });
      }
      return pages;
    } finally {
      try { await doc.destroy(); } catch (e) { /* yoksay */ }
    }
  }

  return { extractPages: extractPages, getLib: getLib };
});
