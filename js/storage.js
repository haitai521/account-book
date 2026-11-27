/* ============================================================
 * storage.js —— 存储层
 * 职责：读写 localStorage、key 管理、版本号、容错降级
 * 不做：业务计算、表单校验
 * ============================================================ */
(function (global) {
  'use strict';

  var SCHEMA_VERSION = 1;

  var KEYS = {
    records: 'ab_records_v1',
    meta: 'ab_meta_v1'
  };

  // localStorage 不可用（隐私模式 / 被禁用）时的内存兜底
  var memory = {
    records: [],
    meta: createMeta()
  };

  function createMeta() {
    return { names: [], projects: [], schemaVersion: SCHEMA_VERSION };
  }

  var persistent = (function probe() {
    try {
      var k = '__ab_probe__';
      global.localStorage.setItem(k, '1');
      global.localStorage.removeItem(k);
      return true;
    } catch (e) {
      return false;
    }
  })();

  function warn(msg, err) {
    if (global.console && console.warn) {
      console.warn('[storage] ' + msg, err || '');
    }
  }

  function readRaw(key) {
    if (!persistent) return null;
    try {
      return global.localStorage.getItem(key);
    } catch (e) {
      warn('读取失败：' + key, e);
      return null;
    }
  }

  function writeRaw(key, value) {
    if (!persistent) return false;
    try {
      global.localStorage.setItem(key, value);
      return true;
    } catch (e) {
      // 配额超限或其它写入失败：降级为内存存储，不阻塞使用
      warn('写入失败，已降级为内存存储：' + key, e);
      persistent = false;
      return false;
    }
  }

  function isObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function parseJSON(raw, fallback) {
    if (raw === null || raw === '') return fallback;
    try {
      return JSON.parse(raw);
    } catch (e) {
      warn('数据损坏，已忽略：' + raw.slice(0, 60), e);
      return fallback;
    }
  }

  function isValidRecord(r) {
    return isObject(r) &&
      typeof r.id === 'string' && r.id !== '' &&
      typeof r.date === 'string' &&
      typeof r.amount === 'number' &&
      isFinite(r.amount) &&
      (r.type === 'income' || r.type === 'expense');
  }

  function sanitizeRecords(list) {
    if (!Array.isArray(list)) return [];
    var seen = {};
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!isValidRecord(r) || seen[r.id]) continue;
      seen[r.id] = true;
      out.push({
        id: r.id,
        date: r.date,
        name: typeof r.name === 'string' ? r.name : '',
        project: typeof r.project === 'string' ? r.project : '',
        type: r.type,
        amount: r.amount,
        note: typeof r.note === 'string' ? r.note : '',
        createdAt: typeof r.createdAt === 'string' ? r.createdAt : '',
        updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : ''
      });
    }
    return out;
  }

  function sanitizeMeta(raw) {
    var meta = createMeta();
    if (!isObject(raw)) return meta;

    // 版本迁移入口：目前只有 v1，后续在此按版本号转换
    if (raw.schemaVersion !== SCHEMA_VERSION) {
      warn('元数据版本不一致，已按当前版本重建（' + raw.schemaVersion + ' → ' + SCHEMA_VERSION + '）');
      meta.names = toList(raw.names);
      meta.projects = toList(raw.projects);
      return meta;
    }

    meta.names = toList(raw.names);
    meta.projects = toList(raw.projects);
    return meta;
  }

  function toList(v) {
    if (!Array.isArray(v)) return [];
    var out = [];
    for (var i = 0; i < v.length; i++) {
      if (typeof v[i] === 'string' && v[i] !== '' && out.indexOf(v[i]) === -1) {
        out.push(v[i]);
      }
    }
    return out.slice(0, 500);
  }

  var Storage = {
    KEYS: KEYS,
    SCHEMA_VERSION: SCHEMA_VERSION,
    isPersistent: function () { return persistent; },

    /** @returns {{records: Array, meta: Object}} */
    load: function () {
      var recordsRaw = readRaw(KEYS.records);
      var metaRaw = readRaw(KEYS.meta);

      var records = sanitizeRecords(parseJSON(recordsRaw, []));
      var meta = sanitizeMeta(parseJSON(metaRaw, null));

      if (!persistent) {
        records = sanitizeRecords(memory.records);
        meta = sanitizeMeta(memory.meta);
      }

      return { records: records, meta: meta };
    },

    saveRecords: function (records) {
      var list = sanitizeRecords(records);
      if (!persistent) {
        memory.records = list;
        return;
      }
      writeRaw(KEYS.records, JSON.stringify(list));
    },

    saveMeta: function (meta) {
      var clean = sanitizeMeta(meta);
      if (!persistent) {
        memory.meta = clean;
        return;
      }
      writeRaw(KEYS.meta, JSON.stringify(clean));
    },

    clear: function () {
      memory.records = [];
      memory.meta = createMeta();
      if (!persistent) return;
      try {
        global.localStorage.removeItem(KEYS.records);
        global.localStorage.removeItem(KEYS.meta);
      } catch (e) {
        warn('清空失败', e);
      }
    }
  };

  global.Storage = Storage;
})(typeof window !== 'undefined' ? window : this);
