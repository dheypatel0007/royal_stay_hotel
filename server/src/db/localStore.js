const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.LOCAL_DATA_DIR || path.join(__dirname, '../../data/db');

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function generateObjectId() {
  return crypto.randomBytes(12).toString('hex');
}

function getNestedValue(obj, fieldPath) {
  if (!obj || !fieldPath) return undefined;
  return fieldPath.split('.').reduce((acc, part) => (acc == null ? undefined : acc[part]), obj);
}

function setNestedValue(obj, fieldPath, val) {
  const parts = fieldPath.split('.');
  let curr = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (curr[parts[i]] == null || typeof curr[parts[i]] !== 'object') {
      curr[parts[i]] = {};
    }
    curr = curr[parts[i]];
  }
  curr[parts[parts.length - 1]] = val;
}

function normalizeVal(v) {
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) {
    const t = Date.parse(v);
    if (!Number.isNaN(t)) return t;
  }
  return v;
}

function matchCondition(val, cond) {
  if (cond === null || cond === undefined) {
    return val === cond;
  }
  if (cond instanceof RegExp) {
    return typeof val === 'string' && cond.test(val);
  }
  if (typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date)) {
    const ops = Object.keys(cond);
    const isOperatorObj = ops.some((k) => k.startsWith('$'));
    if (isOperatorObj) {
      for (const op of ops) {
        const target = cond[op];
        if (op === '$eq') {
          if (String(val) !== String(target)) return false;
        } else if (op === '$ne') {
          if (String(val) === String(target)) return false;
        } else if (op === '$in') {
          const arr = Array.isArray(target) ? target.map(String) : [];
          if (!arr.includes(String(val))) return false;
        } else if (op === '$nin') {
          const arr = Array.isArray(target) ? target.map(String) : [];
          if (arr.includes(String(val))) return false;
        } else if (op === '$gt') {
          if (!(normalizeVal(val) > normalizeVal(target))) return false;
        } else if (op === '$gte') {
          if (!(normalizeVal(val) >= normalizeVal(target))) return false;
        } else if (op === '$lt') {
          if (!(normalizeVal(val) < normalizeVal(target))) return false;
        } else if (op === '$lte') {
          if (!(normalizeVal(val) <= normalizeVal(target))) return false;
        } else if (op === '$regex') {
          const flags = cond.$options || '';
          const re = target instanceof RegExp ? target : new RegExp(target, flags);
          if (typeof val !== 'string' || !re.test(val)) return false;
        } else if (op === '$options') {
          continue;
        } else if (op === '$exists') {
          const exists = val !== undefined && val !== null;
          if (Boolean(target) !== exists) return false;
        }
      }
      return true;
    }
  }
  if (cond instanceof Date) {
    return normalizeVal(val) === cond.getTime();
  }
  return String(val) === String(cond);
}

function matchesFilter(doc, filter = {}) {
  if (!filter || Object.keys(filter).length === 0) return true;
  for (const [key, cond] of Object.entries(filter)) {
    if (key === '$or') {
      if (!Array.isArray(cond) || !cond.some((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    if (key === '$and') {
      if (!Array.isArray(cond) || !cond.every((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    const val = getNestedValue(doc, key);
    if (!matchCondition(val, cond)) return false;
  }
  return true;
}

const modelRegistry = {};

class LocalQuery {
  constructor(model, mode, filter, single = false) {
    this.model = model;
    this.mode = mode;
    this.filter = filter;
    this.single = single;
    this._sort = null;
    this._limit = null;
    this._skip = 0;
    this._populates = [];
    this._select = null;
    this._lean = false;
  }

  sort(sortSpec) {
    this._sort = sortSpec;
    return this;
  }

  limit(n) {
    this._limit = n;
    return this;
  }

  skip(n) {
    this._skip = n;
    return this;
  }

  select(sel) {
    this._select = sel;
    return this;
  }

  lean() {
    this._lean = true;
    return this;
  }

  populate(pathArg, selectArg) {
    if (Array.isArray(pathArg)) {
      pathArg.forEach((p) => this.populate(p));
    } else if (typeof pathArg === 'object' && pathArg !== null) {
      this._populates.push({ path: pathArg.path, select: pathArg.select });
    } else if (typeof pathArg === 'string') {
      this._populates.push({ path: pathArg, select: selectArg });
    }
    return this;
  }

  async exec() {
    const docs = this.model._readAll();
    let results = docs.filter((d) => matchesFilter(d, this.filter));

    if (this._sort) {
      const sortEntries = typeof this._sort === 'string'
        ? this._sort.split(/\s+/).filter(Boolean).map((s) => (s.startsWith('-') ? [s.slice(1), -1] : [s, 1]))
        : Object.entries(this._sort);
      results.sort((a, b) => {
        for (const [field, dir] of sortEntries) {
          const av = normalizeVal(getNestedValue(a, field));
          const bv = normalizeVal(getNestedValue(b, field));
          if (av === bv) continue;
          if (av == null) return 1;
          if (bv == null) return -1;
          return (av < bv ? -1 : 1) * (dir >= 0 ? 1 : -1);
        }
        return 0;
      });
    }

    if (this._skip) results = results.slice(this._skip);
    if (this._limit != null) results = results.slice(0, this._limit);

    let mapped = results.map((d) => this.model._hydrate(d, this._lean));

    for (const pop of this._populates) {
      const refModelName = this.model.refs[pop.path];
      if (!refModelName || !modelRegistry[refModelName]) continue;
      const refModel = modelRegistry[refModelName];
      const refDocs = refModel._readAll();
      const refMap = new Map(refDocs.map((r) => [String(r._id), r]));
      mapped = mapped.map((doc) => {
        const refId = getNestedValue(doc, pop.path);
        if (refId && refMap.has(String(refId))) {
          let populated = structuredClone(refMap.get(String(refId)));
          if (pop.select) {
            populated = applySelect(populated, pop.select);
          }
          setNestedValue(doc, pop.path, populated);
        }
        return doc;
      });
    }

    if (this._select) {
      mapped = mapped.map((d) => applySelect(d, this._select));
    }

    if (this.single) {
      return mapped[0] || null;
    }
    return mapped;
  }

  then(resolve, reject) {
    return this.exec().then(resolve, reject);
  }
}

function applySelect(doc, selectStr) {
  if (!selectStr || typeof selectStr !== 'string') return doc;
  const parts = selectStr.trim().split(/\s+/);
  const excludes = parts.filter((p) => p.startsWith('-')).map((p) => p.slice(1));
  const includes = parts.filter((p) => !p.startsWith('-'));
  const copy = structuredClone(doc);
  if (includes.length > 0) {
    const out = { _id: copy._id };
    for (const inc of includes) {
      if (copy[inc] !== undefined) out[inc] = copy[inc];
    }
    return out;
  }
  for (const exc of excludes) {
    delete copy[exc];
  }
  return copy;
}

class LocalModel {
  constructor(name, schema) {
    this.modelName = name;
    this.schema = schema;
    this.filePath = path.join(DATA_DIR, `${name}.json`);
    this.refs = {};
    this.defaults = {};
    this._extractSchemaMeta(schema);
    modelRegistry[name] = this;
    ensureDir(DATA_DIR);
    if (!fs.existsSync(this.filePath)) {
      fs.writeFileSync(this.filePath, '[]', 'utf8');
    }
  }

  _extractSchemaMeta(schema) {
    if (!schema || !schema.paths) return;
    for (const [pathName, schemaType] of Object.entries(schema.paths)) {
      if (schemaType.options && schemaType.options.ref) {
        this.refs[pathName] = schemaType.options.ref;
      }
      if (schemaType.defaultValue !== undefined) {
        this.defaults[pathName] = schemaType.defaultValue;
      }
    }
  }

  _readAll() {
    ensureDir(DATA_DIR);
    if (!fs.existsSync(this.filePath)) return [];
    const raw = fs.readFileSync(this.filePath, 'utf8');
    if (!raw.trim()) return [];
    return JSON.parse(raw);
  }

  _writeAll(docs) {
    ensureDir(DATA_DIR);
    const json = JSON.stringify(docs, null, 2);
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(tmp, json, 'utf8');
      fs.renameSync(tmp, this.filePath);
    } catch (err) {
      if (err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES')) {
        fs.writeFileSync(this.filePath, json, 'utf8');
        try {
          if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
        } catch {
          // ignore cleanup error
        }
      } else {
        throw err;
      }
    }
  }

  _applyDefaults(input) {
    const doc = structuredClone(input);
    const now = new Date().toISOString();
    if (!doc._id) doc._id = generateObjectId();
    for (const [k, def] of Object.entries(this.defaults)) {
      if (getNestedValue(doc, k) === undefined && k !== '_id') {
        const val = typeof def === 'function' ? def() : structuredClone(def);
        setNestedValue(doc, k, val);
      }
    }
    if (!doc.createdAt) doc.createdAt = now;
    doc.updatedAt = now;
    return doc;
  }

  _hydrate(rawDoc, lean = false) {
    const doc = structuredClone(rawDoc);
    if (lean) return doc;
    const model = this;
    Object.defineProperty(doc, 'save', {
      enumerable: false,
      value: async function () {
        const docs = model._readAll();
        this.updatedAt = new Date().toISOString();
        const plain = JSON.parse(JSON.stringify(this));
        const idx = docs.findIndex((d) => String(d._id) === String(plain._id));
        if (idx >= 0) {
          docs[idx] = plain;
        } else {
          docs.push(plain);
        }
        model._writeAll(docs);
        return this;
      },
    });
    Object.defineProperty(doc, 'toObject', {
      enumerable: false,
      value: function () {
        return JSON.parse(JSON.stringify(this));
      },
    });
    return doc;
  }

  find(filter = {}) {
    return new LocalQuery(this, 'find', filter, false);
  }

  findOne(filter = {}) {
    return new LocalQuery(this, 'findOne', filter, true);
  }

  findById(id) {
    if (!id) return new LocalQuery(this, 'findById', { _id: '__none__' }, true);
    return new LocalQuery(this, 'findById', { _id: String(id) }, true);
  }

  async create(payload) {
    if (Array.isArray(payload)) {
      const created = [];
      for (const item of payload) {
        created.push(await this.create(item));
      }
      return created;
    }
    const docs = this._readAll();
    const doc = this._applyDefaults(payload);
    docs.push(doc);
    this._writeAll(docs);
    return this._hydrate(doc);
  }

  async insertMany(arr) {
    return this.create(arr);
  }

  findByIdAndUpdate(id, update = {}, options = {}) {
    const model = this;
    const execFn = async () => {
      const docs = model._readAll();
      const idx = docs.findIndex((d) => String(d._id) === String(id));
      if (idx === -1) return null;
      const current = docs[idx];
      const next = structuredClone(current);
      if (update.$set || update.$inc || update.$push) {
        if (update.$set) {
          for (const [k, v] of Object.entries(update.$set)) {
            setNestedValue(next, k, v);
          }
        }
        if (update.$inc) {
          for (const [k, v] of Object.entries(update.$inc)) {
            setNestedValue(next, k, (Number(getNestedValue(next, k)) || 0) + Number(v));
          }
        }
        if (update.$push) {
          for (const [k, v] of Object.entries(update.$push)) {
            const arr = getNestedValue(next, k) || [];
            arr.push(v);
            setNestedValue(next, k, arr);
          }
        }
      } else {
        for (const [k, v] of Object.entries(update)) {
          if (k === '_id') continue;
          setNestedValue(next, k, v);
        }
      }
      next.updatedAt = new Date().toISOString();
      docs[idx] = next;
      model._writeAll(docs);
      return model._hydrate(options.new ? next : current);
    };
    return {
      then: (res, rej) => execFn().then(res, rej),
      exec: execFn,
    };
  }

  async findOneAndUpdate(filter, update, options = {}) {
    const existing = await this.findOne(filter);
    if (!existing) {
      if (options.upsert) {
        const base = { ...filter, ...(update.$set || update) };
        return this.create(base);
      }
      return null;
    }
    return this.findByIdAndUpdate(existing._id, update, options);
  }

  async findByIdAndDelete(id) {
    const docs = this._readAll();
    const idx = docs.findIndex((d) => String(d._id) === String(id));
    if (idx === -1) return null;
    const [removed] = docs.splice(idx, 1);
    this._writeAll(docs);
    return this._hydrate(removed);
  }

  async deleteMany(filter = {}) {
    const docs = this._readAll();
    const kept = docs.filter((d) => !matchesFilter(d, filter));
    const deletedCount = docs.length - kept.length;
    this._writeAll(kept);
    return { deletedCount };
  }

  async updateMany(filter = {}, update = {}) {
    const docs = this._readAll();
    let modifiedCount = 0;
    for (let i = 0; i < docs.length; i++) {
      if (matchesFilter(docs[i], filter)) {
        const src = update.$set || update;
        for (const [k, v] of Object.entries(src)) {
          setNestedValue(docs[i], k, v);
        }
        docs[i].updatedAt = new Date().toISOString();
        modifiedCount++;
      }
    }
    this._writeAll(docs);
    return { modifiedCount };
  }

  async countDocuments(filter = {}) {
    const docs = this._readAll();
    return docs.filter((d) => matchesFilter(d, filter)).length;
  }
}

module.exports = {
  LocalModel,
  DATA_DIR,
  generateObjectId,
};
