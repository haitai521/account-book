/* ============================================================
 * validate.js —— 表单校验与金额解析
 * 职责：校验、清洗、把用户输入变成可入库的干净数据
 * 不做：修改数据、读写存储、操作 DOM
 * ============================================================ */
(function (global) {
  'use strict';

  var MAX_AMOUNT = 1e9;

  function isObject(v) {
    return v !== null && typeof v === 'object';
  }

  function str(v) {
    return v == null ? '' : String(v);
  }

  /** 严格校验 YYYY-MM-DD，并确认是真实存在的日期（排除 2026-02-30） */
  function isValidDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var parts = s.split('-');
    var y = Number(parts[0]);
    var m = Number(parts[1]);
    var d = Number(parts[2]);
    var dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y &&
      dt.getUTCMonth() === m - 1 &&
      dt.getUTCDate() === d;
  }

  function round2(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  }

  /**
   * 解析金额输入，支持快捷写法：
   *   "100" / "100.5" / "1,200.00" / "￥300" / "+100"（收入） / "-50"（支出）
   * @param {string|number} raw
   * @param {'income'|'expense'} fallbackType 没有正负号时使用的类型
   * @returns {{ok:boolean, type:string, amount:number, error:string}}
   */
  function parseAmount(raw, fallbackType) {
    var type = fallbackType === 'expense' ? 'expense' : 'income';
    var text = str(raw).trim();

    if (text === '') {
      return { ok: false, type: type, amount: 0, error: '请填写金额' };
    }

    // 去掉货币符号、千分位、空格与“元”
    text = text.replace(/[¥￥,\s]/g, '').replace(/元$/, '');

    var sign = 0;
    if (/^\+/.test(text)) {
      sign = 1;
      text = text.slice(1);
    } else if (/^-/.test(text)) {
      sign = -1;
      text = text.slice(1);
    }

    if (!/^\d+(\.\d+)?$/.test(text)) {
      return { ok: false, type: type, amount: 0, error: '金额只能填数字，如 100 或 99.50' };
    }

    var n = Number(text);

    if (!isFinite(n)) {
      return { ok: false, type: type, amount: 0, error: '金额不合法' };
    }
    if (n <= 0) {
      return { ok: false, type: type, amount: 0, error: '金额必须大于 0' };
    }
    if (n > MAX_AMOUNT) {
      return { ok: false, type: type, amount: 0, error: '金额不能超过 10 亿' };
    }

    if (sign > 0) type = 'income';
    if (sign < 0) type = 'expense';

    return { ok: true, type: type, amount: round2(n), error: '' };
  }

  /**
   * 校验一条记录
   * @param {Object} input 原始表单值
   * @returns {{ok:boolean, errors:Object, data:Object}} data 为清洗后可直接入库的数据
   */
  function record(input) {
    var src = isObject(input) ? input : {};
    var errors = {};

    var date = str(src.date).trim();
    var name = str(src.name).trim();
    var project = str(src.project).trim();
    var type = str(src.type) === 'expense' ? 'expense' : 'income';
    var note = str(src.note).trim();

    if (date === '') {
      errors.date = '请选择日期';
    } else if (!isValidDate(date)) {
      errors.date = '日期格式不正确';
    }

    if (name === '') {
      errors.name = '请填写名字';
    } else if (name.length > 30) {
      errors.name = '名字不能超过 30 个字';
    }

    if (project === '') {
      errors.project = '请填写内容';
    } else if (project.length > 50) {
      errors.project = '内容不能超过 50 个字';
    }

    var parsed = parseAmount(src.amount, type);
    if (!parsed.ok) {
      errors.amount = parsed.error;
    }

    if (note.length > 200) {
      errors.note = '备注不能超过 200 个字';
    }

    var ok = Object.keys(errors).length === 0;

    return {
      ok: ok,
      errors: errors,
      data: ok ? {
        date: date,
        name: name,
        project: project,
        type: parsed.type,
        amount: parsed.amount,
        note: note
      } : null
    };
  }

  global.Validate = {
    record: record,
    parseAmount: parseAmount,
    isValidDate: isValidDate,
    MAX_AMOUNT: MAX_AMOUNT
  };
})(typeof window !== 'undefined' ? window : this);
