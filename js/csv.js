/* ============================================================
 * csv.js —— CSV 导入导出
 * 职责：导出下载、读文件并解析、逐行校验
 * 不做：直接改 UI
 * ============================================================ */
(function (global) {
  'use strict';

  var HEADERS = ['日期', '名字', '内容', '类型', '金额', '备注'];

  function pad(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function stamp() {
    var d = new Date();
    return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) +
      '_' + pad(d.getHours()) + pad(d.getMinutes());
  }

  function escapeCell(value) {
    var s = value == null ? '' : String(value);
    if (/[",\r\n]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function typeLabel(type) {
    return type === 'expense' ? '支出' : '收入';
  }

  function typeValue(raw) {
    var s = String(raw || '').trim().toLowerCase();
    if (s === '收入' || s === 'income' || s === '+' || s === '收') return 'income';
    if (s === '支出' || s === 'expense' || s === '-' || s === '支') return 'expense';
    return '';
  }

  function money(n) {
    var v = Number(n);
    if (!isFinite(v)) v = 0;
    return (Math.round(v * 100) / 100).toFixed(2);
  }

  /**
   * 导出前排序：日期早→晚；同一天按创建时间早→晚；再同则按名字拼音
   * （与明细表默认的「按时间先后」顺序一致，方便在 Excel 里直接看）
   * @param {Array} records
   * @returns {Array} 新数组，不改原数组
   */
  function sortForExport(records) {
    return records.slice().sort(function (a, b) {
      var d = String(a.date).localeCompare(String(b.date));
      if (d !== 0) return d;

      var t = String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
      if (t !== 0) return t;

      return String(a.name).localeCompare(String(b.name), 'zh-Hans-CN');
    });
  }

  /**
   * 生成 CSV 文本
   * @param {Array} records
   * @returns {string}
   */
  function toCSV(records) {
    var lines = [HEADERS.join(',')];

    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      lines.push([
        escapeCell(r.date),
        escapeCell(r.name),
        escapeCell(r.project),
        escapeCell(typeLabel(r.type)),
        escapeCell(money(r.amount)),
        escapeCell(r.note || '')
      ].join(','));
    }

    return '\uFEFF' + lines.join('\r\n');
  }

  /**
   * 解析 CSV 文本（支持引号包裹、字段内换行、CRLF）
   * @param {string} text
   * @returns {Array<Array<string>>}
   */
  function parseCSV(text) {
    var rows = [];
    var row = [];
    var field = '';
    var inQuotes = false;
    var i = 0;

    while (i < text.length) {
      var ch = text.charAt(i);

      if (inQuotes) {
        if (ch === '"') {
          if (text.charAt(i + 1) === '"') {
            field += '"';
            i += 2;
            continue;
          }
          inQuotes = false;
          i += 1;
          continue;
        }
        field += ch;
        i += 1;
        continue;
      }

      if (ch === '"') {
        inQuotes = true;
        i += 1;
        continue;
      }
      if (ch === ',') {
        row.push(field);
        field = '';
        i += 1;
        continue;
      }
      if (ch === '\r') {
        i += 1;
        continue;
      }
      if (ch === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
        i += 1;
        continue;
      }

      field += ch;
      i += 1;
    }

    if (field !== '' || row.length > 0) {
      row.push(field);
      rows.push(row);
    }

    // 去掉完全空白的行
    return rows.filter(function (r) {
      return r.some(function (c) {
        return String(c).trim() !== '';
      });
    });
  }

  function normalizeHeader(text) {
    return String(text || '')
      .replace(/^\uFEFF/, '')
      .replace(/[\s"']/g, '')
      .toLowerCase();
  }

  function findIndex(headers, names) {
    for (var i = 0; i < headers.length; i++) {
      if (names.indexOf(headers[i]) !== -1) return i;
    }
    return -1;
  }

  /**
   * 把 CSV 行转成记录
   * @returns {{ok:boolean, skipped:number, records:Array, messages:Array<string>}}
   */
  function rowsToRecords(rows) {
    var messages = [];
    var records = [];
    var skipped = 0;

    if (!rows.length) {
      return { ok: true, skipped: 0, records: [], messages: ['文件是空的'] };
    }

    var first = rows[0].map(normalizeHeader);
    var hasHeader = first.indexOf('日期') !== -1 || first.indexOf('date') !== -1;

    var idx = { date: 0, name: 1, project: 2, type: 3, amount: 4, note: 5 };
    var start = 0;

    if (hasHeader) {
      start = 1;
      idx = {
        date: findIndex(first, ['日期', 'date']),
        name: findIndex(first, ['名字', 'name']),
        // 「内容」是「项目」改名后的列，两种表头都认，老文件还能继续导入
        project: findIndex(first, ['内容', '项目', 'project', 'content']),
        type: findIndex(first, ['类型', 'type']),
        amount: findIndex(first, ['金额', 'amount']),
        note: findIndex(first, ['备注', 'note'])
      };

      if (idx.date === -1 || idx.amount === -1) {
        return {
          ok: false,
          skipped: 0,
          records: [],
          messages: ['表头缺少「日期」或「金额」列，导入已取消']
        };
      }
    }

    for (var i = start; i < rows.length; i++) {
      var cells = rows[i];
      var lineNo = i + 1;
      var get = function (key) {
        var at = idx[key];
        return at >= 0 && at < cells.length ? cells[at] : '';
      };

      var date = String(get('date')).trim();
      var name = String(get('name')).trim();
      var project = String(get('project')).trim();
      var type = typeValue(get('type'));
      var rawAmount = String(get('amount')).trim().replace(/[¥￥,\s]/g, '');
      var note = String(get('note')).trim();

      if (!global.Validate.isValidDate(date)) {
        skipped++;
        messages.push('第 ' + lineNo + ' 行：日期「' + date + '」不合法，已跳过');
        continue;
      }
      if (name === '' || project === '') {
        skipped++;
        messages.push('第 ' + lineNo + ' 行：名字或内容为空，已跳过');
        continue;
      }

      var negative = /^-/.test(rawAmount);
      rawAmount = rawAmount.replace(/^[+-]/, '');
      var amount = Number(rawAmount);

      if (!isFinite(amount) || amount <= 0) {
        skipped++;
        messages.push('第 ' + lineNo + ' 行：金额「' + get('amount') + '」不合法，已跳过');
        continue;
      }
      if (!type) type = negative ? 'expense' : 'income';

      records.push(global.Model.createRecord({
        date: date,
        name: name,
        project: project,
        type: type,
        amount: amount,
        note: note
      }));
    }

    return { ok: true, skipped: skipped, records: records, messages: messages };
  }

  function download(text, filename) {
    var blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();

    setTimeout(function () {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 0);
  }

  /**
   * 导出并触发下载（导出的行按时间先后排序）
   * @param {Array} records
   */
  function exportCSV(records) {
    if (!records || records.length === 0) {
      return { ok: false, message: '当前没有可导出的记录' };
    }
    download(toCSV(sortForExport(records)), '记账本_' + stamp() + '.csv');
    return { ok: true, message: '已导出 ' + records.length + ' 条记录' };
  }

  /**
   * 读取文件并解析为记录
   * @param {File} file
   * @returns {Promise<{ok:boolean, skipped:number, records:Array, messages:Array<string>}>}
   */
  function importCSV(file) {
    return new Promise(function (resolve) {
      if (!file) {
        resolve({ ok: false, skipped: 0, records: [], messages: ['没有选择文件'] });
        return;
      }

      var reader = new FileReader();

      reader.onerror = function () {
        resolve({ ok: false, skipped: 0, records: [], messages: ['文件读取失败'] });
      };

      reader.onload = function () {
        try {
          var text = String(reader.result || '');
          var rows = parseCSV(text);
          resolve(rowsToRecords(rows));
        } catch (e) {
          resolve({ ok: false, skipped: 0, records: [], messages: ['解析失败：' + e.message] });
        }
      };

      reader.readAsText(file, 'UTF-8');
    });
  }

  global.CSV = {
    HEADERS: HEADERS,
    toCSV: toCSV,
    sortForExport: sortForExport,
    parseCSV: parseCSV,
    rowsToRecords: rowsToRecords,
    export: exportCSV,
    import: importCSV
  };
})(typeof window !== 'undefined' ? window : this);
