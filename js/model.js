/* ============================================================
 * model.js —— 数据模型 + 业务计算
 * 职责：增删改、汇总、分组、筛选、排序
 * 不做：DOM 操作、读写存储
 * 所有函数都不修改传入数组，返回新数组/新对象
 * ============================================================ */
(function (global) {
  'use strict';

  var MAX_AMOUNT = 1e9;

  function round2(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  }

  function nowISO() {
    return new Date().toISOString();
  }

  function createId() {
    return 'r_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
  }

  function objAssign() {
    var out = {};
    for (var i = 0; i < arguments.length; i++) {
      var src = arguments[i];
      if (!src) continue;
      for (var k in src) {
        if (Object.prototype.hasOwnProperty.call(src, k)) out[k] = src[k];
      }
    }
    return out;
  }

  function amountOf(r) {
    var n = Number(r.amount);
    return isFinite(n) ? n : 0;
  }

  var Model = {
    ROUND2: round2,

    /** 由校验后的干净数据生成一条记录 */
    createRecord: function (input) {
      var ts = nowISO();
      return {
        id: createId(),
        date: input.date,
        name: input.name,
        project: input.project,
        type: input.type,
        amount: round2(amountOf(input)),
        note: input.note || '',
        createdAt: ts,
        updatedAt: ts
      };
    },

    /** @returns {Array} 新数组 */
    add: function (records, record) {
      return records.concat([record]);
    },

    /** @returns {Array} 新数组 */
    update: function (records, id, patch) {
      return records.map(function (r) {
        if (r.id !== id) return r;
        var next = objAssign(r, patch, { updatedAt: nowISO() });
        next.amount = round2(amountOf(next));
        return next;
      });
    },

    /** @returns {Array} 新数组 */
    remove: function (records, id) {
      return records.filter(function (r) {
        return r.id !== id;
      });
    },

    /** @returns {{income:number, expense:number, balance:number, status:string, count:number}} */
    calcSummary: function (records) {
      var income = 0;
      var expense = 0;

      for (var i = 0; i < records.length; i++) {
        var amt = amountOf(records[i]);
        if (records[i].type === 'income') income += amt;
        else if (records[i].type === 'expense') expense += amt;
      }

      income = round2(income);
      expense = round2(expense);
      var balance = round2(income - expense);

      return {
        income: income,
        expense: expense,
        balance: balance,
        status: balance > 0 ? '盈利' : balance < 0 ? '亏损' : '持平',
        count: records.length
      };
    },

    /**
     * 按字段分组汇总
     * @param {Array} records
     * @param {'name'|'project'} key
     * @returns {Array<{key:string, count:number, income:number, expense:number, balance:number, status:string}>}
     */
    groupSummary: function (records, key) {
      var groups = new Map();

      for (var i = 0; i < records.length; i++) {
        var r = records[i];
        var name = String(r[key] == null ? '' : r[key]);
        if (!groups.has(name)) groups.set(name, []);
        groups.get(name).push(r);
      }

      var out = [];
      groups.forEach(function (list, name) {
        var sum = Model.calcSummary(list);
        out.push({
          key: name,
          count: sum.count,
          income: sum.income,
          expense: sum.expense,
          balance: sum.balance,
          status: sum.status
        });
      });

      out.sort(function (a, b) {
        return String(a.key).localeCompare(String(b.key), 'zh-Hans-CN');
      });

      return out;
    },

    /** 合并行的键：同一天 + 同一个人（用 || 拼接，可直接放进 data-* 属性） */
    groupKey: function (r) {
      return String(r.date) + '||' + String(r.name);
    },

    /**
     * 把明细按「日期 + 名字」合并成行
     * 同一天同一个人的多笔内容合成一行；日期不同就另起一行
     * @param {Array} records
     * @param {{key:string, order:string}} sort
     * @returns {Array<{key:string, date:string, name:string, records:Array,
     *   count:number, income:number, expense:number, balance:number, notes:Array<string>}>}
     */
    groupByDateName: function (records, sort) {
      var map = new Map();

      for (var i = 0; i < records.length; i++) {
        var r = records[i];
        var key = Model.groupKey(r);
        if (!map.has(key)) {
          map.set(key, { key: key, date: r.date, name: r.name, records: [] });
        }
        map.get(key).records.push(r);
      }

      var groups = [];

      map.forEach(function (g) {
        // 同一行内按录入时间先后排，保证「先发生的在上面」
        var list = g.records.slice().sort(function (a, b) {
          var x = String(a.createdAt || '');
          var y = String(b.createdAt || '');
          if (x !== y) return x < y ? -1 : 1;
          return String(a.id) < String(b.id) ? -1 : 1;
        });

        var sum = Model.calcSummary(list);
        var notes = [];

        list.forEach(function (r) {
          var n = String(r.note || '').trim();
          if (n && notes.indexOf(n) === -1) notes.push(n);
        });

        groups.push({
          key: g.key,
          date: g.date,
          name: g.name,
          records: list,
          count: list.length,
          income: sum.income,
          expense: sum.expense,
          balance: sum.balance,
          notes: notes
        });
      });

      return Model.sortGroups(groups, sort);
    },

    /**
     * 合并行的排序
     * 主键按当前排序规则，次序固定为「日期先后（早→晚）→ 名字升序」
     */
    sortGroups: function (groups, sort) {
      var key = (sort && sort.key) || 'date';
      var order = (sort && sort.order) === 'asc' ? 'asc' : 'desc';
      var dir = order === 'asc' ? 1 : -1;

      function byText(a, b) {
        return String(a).localeCompare(String(b), 'zh-Hans-CN');
      }

      var list = groups.slice();

      list.sort(function (a, b) {
        var primary = 0;

        if (key === 'amount') {
          primary = a.balance - b.balance;
        } else if (key === 'name') {
          primary = byText(a.name, b.name);
        } else if (key === 'project') {
          primary = byText(a.records[0] ? a.records[0].project : '', b.records[0] ? b.records[0].project : '');
        } else {
          primary = String(a.date) < String(b.date) ? -1 : String(a.date) > String(b.date) ? 1 : 0;
        }

        if (primary !== 0) return primary * dir;

        // 打平时固定：按时间先后（早的在前），同日期按名字拼音
        var d = String(a.date).localeCompare(String(b.date));
        if (d !== 0) return d;
        return byText(a.name, b.name);
      });

      return list;
    },

    /** @returns {Array} 过滤后的新数组 */
    filter: function (records, filter) {
      var f = filter || {};
      var start = f.startDate || '';
      var end = f.endDate || '';
      var name = f.name || '';
      var project = f.project || '';
      var type = f.type || '';
      var keyword = String(f.keyword || '').trim().toLowerCase();

      return records.filter(function (r) {
        if (start && r.date < start) return false;
        if (end && r.date > end) return false;
        if (name && r.name !== name) return false;
        if (project && r.project !== project) return false;
        if (type && r.type !== type) return false;

        if (keyword) {
          var hay = (r.name + ' ' + r.project + ' ' + (r.note || '')).toLowerCase();
          if (hay.indexOf(keyword) === -1) return false;
        }
        return true;
      });
    },

    /** @returns {Array} 排序后的新数组（不改变原数组） */
    sort: function (records, sort) {
      var key = (sort && sort.key) || 'date';
      var order = (sort && sort.order) === 'asc' ? 'asc' : 'desc';
      var dir = order === 'asc' ? 1 : -1;

      var list = records.slice();

      list.sort(function (a, b) {
        var result = 0;

        if (key === 'amount') {
          result = amountOf(a) - amountOf(b);
        } else if (key === 'type') {
          result = String(a.type).localeCompare(String(b.type));
        } else if (key === 'name' || key === 'project') {
          result = String(a[key] || '').localeCompare(String(b[key] || ''), 'zh-Hans-CN');
        } else {
          result = String(a.date).localeCompare(String(b.date));
        }

        if (result === 0) {
          result = String(a.id).localeCompare(String(b.id));
        }

        return result * dir;
      });

      return list;
    },

    round2: round2,
    MAX_AMOUNT: MAX_AMOUNT
  };

  global.Model = Model;
})(typeof window !== 'undefined' ? window : this);
